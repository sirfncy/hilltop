/** Kodläget för ett ärende utifrån GitHub (brancher, pull requests och commits som nämner nyckeln). */

export type GitLink = {
  id: string;
  repo: string;
  kind: "branch" | "pull_request" | "commit";
  /** Branchens namn, PR-numret eller commitens sha */
  ref: string;
  title: string | null;
  url: string | null;
  state: "open" | "merged" | "closed" | null;
  environment: "staging" | "production" | null;
  updated_at: string;
};

export type CodeStatus = "production" | "staging" | "review" | "dev";

/** Längst fram vinner: produktion > staging > pull request öppen > under utveckling. */
export function codeStatus(links: Pick<GitLink, "kind" | "state" | "environment">[]): CodeStatus | null {
  if (!links.length) return null;
  if (links.some((l) => l.environment === "production")) return "production";
  if (links.some((l) => l.environment === "staging")) return "staging";
  if (links.some((l) => l.kind === "pull_request" && l.state === "open")) return "review";
  return "dev";
}

export const CODE_STATUS_LABEL: Record<CodeStatus, string> = {
  production: "I produktion",
  staging: "I staging",
  review: "Pull request öppen",
  dev: "Under utveckling",
};

export const CODE_STATUS_TONE: Record<CodeStatus, string> = {
  production: "bg-leaf-100 text-leaf-900",
  staging: "bg-primary-soft text-primary",
  review: "bg-subtle text-ink-2",
  dev: "bg-subtle text-muted",
};

/** Kortare visning av en git-länk: "#12", "HIL-3-meny" eller "a1b2c3d". */
export function gitLinkLabel(l: Pick<GitLink, "kind" | "ref">) {
  if (l.kind === "pull_request") return `#${l.ref}`;
  if (l.kind === "commit") return l.ref.slice(0, 7);
  return l.ref;
}
