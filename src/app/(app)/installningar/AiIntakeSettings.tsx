"use client";

import { useState, useTransition, type ReactNode } from "react";
import { Hash, Mail, Sparkles } from "lucide-react";
import { FilterMenu } from "@/components/FilterMenu";
import type { AiIntakeSettingsProps } from "@/lib/intake/settings";
import { disconnectSlack, runGmailIntakeNow, saveAiIntake, saveSlackBotToken, setSlackProject } from "@/lib/actions/intake";

type Msg = { text: string; ok?: boolean } | null;

const DECISIONS: Record<string, { label: string; tone: "leaf" | "muted" | "alert" }> = {
  created: { label: "Ärende skapat", tone: "leaf" },
  duplicate: { label: "Fanns redan", tone: "muted" },
  ignored: { label: "Inget ärende", tone: "muted" },
  no_project: { label: "Inget projekt valt", tone: "alert" },
  error: { label: "Gick inte", tone: "alert" },
  processing: { label: "Pågår", tone: "muted" },
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Claude läser Gmail (om du vill) och Slack och skapar ärenden när någon ber om arbete. */
export function AiIntakeSettings(props: AiIntakeSettingsProps) {
  const { demo, missing, gmail, projects, slack, recent } = props;
  const [projectId, setProjectId] = useState(props.projectId ?? "");
  const [gmailOn, setGmailOn] = useState(gmail.enabled);
  const [slackOn, setSlackOn] = useState(slack?.enabled ?? false);
  const [slackProject, setSlackProjectState] = useState(slack?.connection?.projectId ?? "");
  const [token, setToken] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [runMsg, setRunMsg] = useState<Msg>(null);
  const [slackMsg, setSlackMsg] = useState<Msg>(null);
  const [pending, startTransition] = useTransition();
  const [running, startRun] = useTransition();

  const save = (input: Parameters<typeof saveAiIntake>[0]) =>
    startTransition(async () => {
      const res = await saveAiIntake(input);
      setMsg(res.error ? { text: res.error } : { text: "Sparat.", ok: true });
    });

  const runNow = () =>
    startRun(async () => {
      setRunMsg(null);
      const res = await runGmailIntakeNow();
      if (res.error) return setRunMsg({ text: res.error });
      const parts = [
        plural(res.created ?? 0, "nytt ärende", "nya ärenden"),
        `${res.skipped ?? 0} hoppades över`,
        res.errors ? `${res.errors} gick inte` : null,
      ].filter(Boolean);
      setRunMsg({ text: parts.join(", ") + ".", ok: true });
    });

  const slackAction = (fn: () => Promise<{ error?: string }>, ok: string) =>
    startTransition(async () => {
      const res = await fn();
      setSlackMsg(res.error ? { text: res.error } : { text: ok, ok: true });
    });

  // Det som saknas för att Claude ska kunna arbeta
  const notes: string[] = [];
  if (demo) notes.push("Finns när Supabase är kopplat.");
  else {
    if (missing.anthropic) notes.push("Claude är inte uppsatt än: ANTHROPIC_API_KEY saknas i .env.local. Inget läses förrän den finns.");
    if (missing.service) notes.push("SUPABASE_SECRET_KEY saknas i .env.local – den behövs för att spara Claudes ärenden.");
    if (!projectId) notes.push("Välj vilket projekt ärendena ska hamna i.");
  }

  const canRun = !demo && !missing.anthropic && !missing.service && !missing.google && gmail.connected && gmail.hasScope !== false && Boolean(projectId);

  return (
    <div className="space-y-3">
      <Card icon={<Sparkles size={18} />} title="Claude skapar ärenden">
        <p className="mt-0.5 text-sm text-muted">
          Claude läser nya meddelanden och skapar ett ärende när någon ber om arbete som inte redan finns. Nämns en person i
          meddelandet tilldelas ärendet till hen. Ärendena märks som skapade av Claude och du får en notis.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <span className="text-ink-2">Ärendena hamnar i</span>
          <FilterMenu
            label="Projekt för Claudes ärenden"
            allLabel="Välj projekt"
            options={projects}
            value={projectId}
            searchPlaceholder="Sök projekt…"
            onChange={(v) => {
              setProjectId(v);
              save({ projectId: v || null });
            }}
          />
          {pending && <span className="text-xs text-muted">Sparar…</span>}
          {!pending && msg && <span className={`text-xs ${msg.ok ? "text-leaf-900" : "text-alert"}`}>{msg.text}</span>}
        </div>

        {notes.length > 0 && (
          <ul className="mt-3 space-y-1 text-xs text-muted">
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
      </Card>

      <Card icon={<Mail size={18} />} title="Gmail">
        <label className="mt-1 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={gmailOn}
            disabled={demo}
            onChange={(e) => {
              setGmailOn(e.target.checked);
              save({ gmail: e.target.checked });
            }}
            className="accent-primary"
          />
          Låt Claude läsa min Gmail och skapa ärenden
        </label>
        <p className="mt-1 text-xs text-muted">
          Bara mejl i inkorgen från senaste dygnet, och bara läsning – ingenting skickas eller ändras i din mejl. Varje mejl
          bedöms en gång.
        </p>

        {!demo && missing.google && (
          <p className="mt-2 text-xs text-muted">Google-kopplingen är inte uppsatt än (GOOGLE_CLIENT_ID och GOOGLE_CLIENT_SECRET saknas).</p>
        )}
        {!demo && !missing.google && !gmail.connected && (
          <p className="mt-2 text-xs text-muted">
            Koppla Google först.{" "}
            <a href="/api/google/connect" className="text-primary hover:underline">
              Koppla Google
            </a>
          </p>
        )}
        {!demo && gmail.connected && gmail.hasScope === false && (
          <p className="mt-2 text-xs text-muted">
            Hilltop får inte läsa din Gmail än. Koppla om Google och godkänn Gmail.{" "}
            <a href="/api/google/connect" className="text-primary hover:underline">
              Koppla om Google
            </a>
          </p>
        )}
        {gmailOn && !demo && missing.cron && (
          <p className="mt-2 text-xs text-muted">
            Automatisk körning är inte schemalagd än (CRON_SECRET saknas) – använd ”Kör nu” så länge.
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={runNow}
            disabled={!canRun || running}
            className="rounded-md border border-line px-3 py-1.5 text-sm font-medium text-ink hover:bg-subtle disabled:cursor-not-allowed disabled:text-muted"
          >
            {running ? "Läser mejl…" : "Kör nu"}
          </button>
          {runMsg && <span className={`text-xs ${runMsg.ok ? "text-leaf-900" : "text-alert"}`}>{runMsg.text}</span>}
        </div>
      </Card>

      {slack && (
        <Card icon={<Hash size={18} />} title="Slack" badge="Admin">
          {slack.connection ? (
            <>
              <p className="mt-0.5 text-sm text-muted">
                Kopplad till {slack.connection.teamName ?? "er arbetsyta"}. Claude läser meddelanden i kanaler där Hilltop-appen
                är inbjuden.
              </p>
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={slackOn}
                  disabled={!slack.connection.connectedByMe}
                  onChange={(e) => {
                    setSlackOn(e.target.checked);
                    save({ slack: e.target.checked });
                  }}
                  className="accent-primary"
                />
                Låt Claude läsa Slack och skapa ärenden
              </label>
              {!slack.connection.connectedByMe && (
                <p className="mt-1 text-xs text-muted">Slack kopplades av en annan admin – det är den personen som slår av och på.</p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
                <span className="text-ink-2">Slack-ärenden hamnar i</span>
                <FilterMenu
                  label="Projekt för Slack-ärenden"
                  allLabel="Samma som ovan"
                  options={projects}
                  value={slackProject}
                  searchPlaceholder="Sök projekt…"
                  onChange={(v) => {
                    setSlackProjectState(v);
                    slackAction(() => setSlackProject(v || null), "Sparat.");
                  }}
                />
                <button
                  type="button"
                  onClick={() => slackAction(disconnectSlack, "Slack är bortkopplat.")}
                  className="ml-auto text-sm text-muted hover:text-alert"
                >
                  Koppla bort
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="mt-0.5 text-sm text-muted">
                Bjud in Hilltop-appen i de kanaler Claude ska läsa. Kräver en Slack-app för er arbetsyta (se GUIDE.md).
              </p>
              {!slack.eventsReady && !demo && (
                <p className="mt-2 text-xs text-muted">Slack-appen är inte uppsatt än: SLACK_SIGNING_SECRET saknas i .env.local.</p>
              )}
              {slack.oauthReady ? (
                <a
                  href="/api/slack/oauth"
                  className="mt-3 inline-block rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover"
                >
                  Koppla Slack
                </a>
              ) : (
                <form
                  className="mt-3 flex flex-wrap items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    slackAction(async () => {
                      const res = await saveSlackBotToken(token);
                      if (!res.error) setToken("");
                      return res;
                    }, "Slack är kopplat.");
                  }}
                >
                  <input
                    type="password"
                    value={token}
                    disabled={demo}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="Bot-token (xoxb-…)"
                    aria-label="Slack-appens bot-token"
                    autoComplete="off"
                    className="min-w-56 flex-1 rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-primary disabled:text-muted"
                  />
                  <button
                    type="submit"
                    disabled={demo || !token.trim() || pending}
                    className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:opacity-50"
                  >
                    Koppla
                  </button>
                </form>
              )}
            </>
          )}
          {slackMsg && <p className={`mt-2 text-xs ${slackMsg.ok ? "text-leaf-900" : "text-alert"}`}>{slackMsg.text}</p>}
        </Card>
      )}

      <section className="pt-4">
        <h3 className="text-xs font-medium uppercase tracking-wider text-muted">Senast bedömt av Claude</h3>
        {recent.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Inget än.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface">
            {recent.map((r) => {
              const d = DECISIONS[r.decision ?? ""] ?? { label: r.decision ?? "–", tone: "muted" as const };
              return (
                <li key={r.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                  <span className="mt-0.5 shrink-0 text-muted" aria-label={r.source === "gmail" ? "Gmail" : "Slack"}>
                    {r.source === "gmail" ? <Mail size={14} /> : <Hash size={14} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-ink-2">{r.summary ?? "(utan ämne)"}</span>
                    <span className="mt-0.5 block text-xs text-muted">
                      {new Date(r.processedAt).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-xs ${
                      d.tone === "leaf" ? "bg-leaf-100 text-leaf-900" : d.tone === "alert" ? "bg-subtle text-alert" : "bg-subtle text-muted"
                    }`}
                  >
                    {d.label}
                    {r.taskKey ? ` · ${r.taskKey}` : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function Card({ icon, title, badge, children }: { icon: ReactNode; title: string; badge?: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-4 rounded-xl border border-line bg-surface px-5 py-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">{icon}</span>
      <div className="min-w-0 flex-1">
        <h3 className="flex items-center gap-2 font-medium">
          {title}
          {badge && <span className="rounded bg-subtle px-1.5 py-0.5 text-xs font-normal text-muted">{badge}</span>}
        </h3>
        {children}
      </div>
    </div>
  );
}
