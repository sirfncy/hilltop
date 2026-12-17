import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * GitHub-kopplingen. GitHub skickar en webhook (push och pull request) till
 * /api/github/webhook från den organisation eller profil där koden ligger. Ärenden hittas på
 * sin nyckel (t.ex. HIL-12) i branchens namn, PR-titeln eller commit-meddelandet.
 * En push till en staging- eller produktionsbranch flyttar ärendet dit.
 *
 * Ställs in med miljövariabler (i Vercel):
 *   GITHUB_WEBHOOK_SECRET        – samma hemlighet som i webhookens "Secret" hos GitHub (krävs)
 *   GITHUB_STAGING_BRANCHES      – kommaseparerade, standard: staging, develop, dev, stage
 *   GITHUB_PRODUCTION_BRANCHES   – kommaseparerade, standard: main, master, production, prod
 */

export type GithubConnection = {
  webhook_secret: string;
  staging_branches: string[];
  production_branches: string[];
};

const list = (raw: string | undefined, fallback: string[]) => {
  const items = (raw ?? "").split(/[,\s]+/).map((b) => b.trim()).filter(Boolean);
  return items.length ? items : fallback;
};

/** Kopplingen från miljövariablerna. null = ingen hemlighet satt (webhooken svarar 404). */
export function githubConfig(): GithubConnection | null {
  const secret = process.env.GITHUB_WEBHOOK_SECRET?.trim();
  if (!secret) return null;
  return {
    webhook_secret: secret,
    staging_branches: list(process.env.GITHUB_STAGING_BRANCHES, ["staging", "develop", "dev", "stage"]),
    production_branches: list(process.env.GITHUB_PRODUCTION_BRANCHES, ["main", "master", "production", "prod"]),
  };
}

/** Stämmer signaturen (X-Hub-Signature-256) med hemligheten? */
export function validSignature(body: string, signature: string | null, secret: string) {
  if (!signature?.startsWith("sha256=")) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Nycklar i en text, oavsett skiftläge: "feature/hil-12-meny" → ["HIL-12"]. */
export function keysIn(...texts: (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const t of texts) {
    for (const m of (t ?? "").matchAll(/(?:^|[^A-Za-z0-9])([A-Za-z][A-Za-z0-9]{1,9})-(\d{1,6})(?![0-9])/g)) {
      out.add(`${m[1].toUpperCase()}-${Number(m[2])}`);
    }
  }
  return [...out];
}

type Env = "staging" | "production" | null;
const RANK = { production: 2, staging: 1 } as const;
const higher = (a: Env, b: Env): Env => ((a ? RANK[a] : 0) >= (b ? RANK[b] : 0) ? a : b);

function envOf(branch: string, conn: GithubConnection): Env {
  const b = branch.toLowerCase();
  if (conn.production_branches.some((p) => p.toLowerCase() === b)) return "production";
  if (conn.staging_branches.some((p) => p.toLowerCase() === b)) return "staging";
  return null;
}

/** Nyckel → ärendets id (Hilltop-nyckel eller Jira-nyckel). */
async function resolveKeys(db: SupabaseClient, keys: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const wanted = [...new Set(keys)].slice(0, 50);
  if (!wanted.length) return out;
  const parsed = wanted.map((k) => ({ key: k, code: k.slice(0, k.lastIndexOf("-")), number: Number(k.slice(k.lastIndexOf("-") + 1)) }));
  const { data: projects } = await db.from("projects").select("id, code").in("code", [...new Set(parsed.map((p) => p.code))]);
  const codeById = new Map((projects ?? []).map((p) => [p.id as string, p.code as string]));
  const [{ data: byNumber }, { data: byJira }] = await Promise.all([
    codeById.size
      ? db.from("tasks").select("id, number, project_id").in("project_id", [...codeById.keys()]).in("number", parsed.map((p) => p.number))
      : Promise.resolve({ data: [] }),
    db.from("tasks").select("id, jira_issue_key").in("jira_issue_key", wanted),
  ]);
  for (const t of (byNumber ?? []) as { id: string; number: number; project_id: string }[]) {
    const key = `${codeById.get(t.project_id)}-${t.number}`;
    if (wanted.includes(key)) out.set(key, t.id);
  }
  for (const t of (byJira ?? []) as { id: string; jira_issue_key: string }[]) if (!out.has(t.jira_issue_key)) out.set(t.jira_issue_key, t.id);
  return out;
}

type Row = {
  task_id: string;
  repo: string;
  kind: "branch" | "pull_request" | "commit";
  ref: string;
  title: string | null;
  url: string | null;
  state: "open" | "merged" | "closed" | null;
  environment: Env;
  author: string | null;
};

/** Sparar raderna. Ett ärende som redan nått produktion flyttas aldrig tillbaka till staging. */
async function save(db: SupabaseClient, rows: Row[]) {
  if (!rows.length) return;
  const { data: existing } = await db
    .from("task_git_links")
    .select("task_id, repo, kind, ref, environment")
    .in("task_id", [...new Set(rows.map((r) => r.task_id))])
    .in("ref", [...new Set(rows.map((r) => r.ref))]);
  const old = new Map((existing ?? []).map((e) => [`${e.task_id}|${e.repo}|${e.kind}|${e.ref}`, e.environment as Env]));
  const now = new Date().toISOString();
  const merged = new Map<string, Row & { updated_at: string }>();
  for (const r of rows) {
    const k = `${r.task_id}|${r.repo}|${r.kind}|${r.ref}`;
    const prev = merged.get(k);
    merged.set(k, { ...r, environment: higher(higher(old.get(k) ?? null, prev?.environment ?? null), r.environment), updated_at: now });
  }
  const { error } = await db.from("task_git_links").upsert([...merged.values()], { onConflict: "task_id,repo,kind,ref" });
  if (error) console.error("github save:", error.message);
}

type PushPayload = {
  ref: string;
  deleted?: boolean;
  repository: { full_name: string; html_url: string };
  commits?: { id: string; message: string; url: string; author?: { name?: string } }[];
  pusher?: { name?: string };
};

type PullPayload = {
  action: string;
  repository: { full_name: string };
  pull_request: {
    number: number;
    title: string;
    html_url: string;
    state: "open" | "closed";
    merged?: boolean;
    head: { ref: string };
    base: { ref: string };
    user?: { login?: string };
  };
};

/** Tar hand om en händelse från GitHub. Returnerar hur många ärenden som berördes. */
export async function handleGithubEvent(db: SupabaseClient, conn: GithubConnection, event: string, payload: unknown): Promise<number> {
  if (event === "push") {
    const p = payload as PushPayload;
    if (!p.ref?.startsWith("refs/heads/")) return 0;
    const branch = p.ref.slice("refs/heads/".length);
    const repo = p.repository.full_name;
    const env = envOf(branch, conn);
    const branchKeys = keysIn(branch);
    const commits = (p.commits ?? []).map((c) => ({ ...c, keys: keysIn(c.message) }));
    // En merge-commit ("Merge pull request #4 from org/hil-12-meny") bär nyckeln i branchens namn
    const ids = await resolveKeys(db, [...branchKeys, ...commits.flatMap((c) => c.keys)]);

    if (p.deleted) {
      const taskIds = branchKeys.map((k) => ids.get(k)).filter((id): id is string => Boolean(id));
      if (taskIds.length) await db.from("task_git_links").delete().eq("repo", repo).eq("kind", "branch").eq("ref", branch).in("task_id", taskIds);
      return taskIds.length;
    }

    const rows: Row[] = [];
    for (const k of branchKeys) {
      const id = ids.get(k);
      if (id) rows.push({ task_id: id, repo, kind: "branch", ref: branch, title: null, url: `${p.repository.html_url}/tree/${branch}`, state: null, environment: env, author: p.pusher?.name ?? null });
    }
    for (const c of commits) {
      for (const k of c.keys) {
        const id = ids.get(k);
        if (id) rows.push({ task_id: id, repo, kind: "commit", ref: c.id, title: c.message.split("\n")[0].slice(0, 200), url: c.url, state: null, environment: env, author: c.author?.name ?? null });
      }
    }
    // Hamnar en push i staging/produktion flyttas också ärendenas pull requests och brancher dit
    if (env) {
      const moved = [...new Set(rows.map((r) => r.task_id))];
      if (moved.length) {
        const { data: others } = await db.from("task_git_links").select("task_id, repo, kind, ref, title, url, state, environment, author").eq("repo", repo).in("task_id", moved).neq("kind", "commit");
        for (const o of (others ?? []) as Row[]) rows.push({ ...o, environment: env });
      }
    }
    await save(db, rows);
    return new Set(rows.map((r) => r.task_id)).size;
  }

  if (event === "pull_request") {
    const { pull_request: pr, repository } = payload as PullPayload;
    const keys = keysIn(pr.title, pr.head.ref);
    const ids = await resolveKeys(db, keys);
    const state = pr.merged ? "merged" : pr.state;
    const env = pr.merged ? envOf(pr.base.ref, conn) : null;
    const rows: Row[] = [...new Set(ids.values())].map((task_id) => ({
      task_id,
      repo: repository.full_name,
      kind: "pull_request",
      ref: String(pr.number),
      title: pr.title.slice(0, 200),
      url: pr.html_url,
      state,
      environment: env,
      author: pr.user?.login ?? null,
    }));
    await save(db, rows);
    return rows.length;
  }
  return 0;
}

