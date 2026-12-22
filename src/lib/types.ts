export type AppRole = "admin" | "projektledare" | "medarbetare";

/** Anställdas yrkesroll – styr vilken arbetstyp som är förvald vid tidrapportering. */
export type WorkRole = "designer" | "backend" | "frontend" | "projektledare";

export type Profile = {
  id: string;
  full_name: string | null;
  email: string | null;
  role: AppRole;
  /** "kund" = extern användare som bara ser sina projekt */
  user_type?: "anstalld" | "kund";
  avatar_url?: string | null;
  /** IANA-tidszon, t.ex. Europe/Stockholm eller Asia/Karachi */
  time_zone?: string | null;
  work_role?: WorkRole | null;
  /** Utseende och språk följer kontot (null = inte valt än) */
  theme_mode?: "light" | "dark" | "auto" | null;
  theme_accent?: "blue" | "green" | "yellow" | null;
  locale?: "sv" | "en" | null;
};

export type WorkType = { id: string; key: string; name: string };

export type Task = {
  id: string;
  title: string;
  status: "inbox" | "todo" | "in_progress" | "done";
  source: "manual" | "jira" | "gmail" | "calendar" | "severa" | "slack" | "claude";
  scheduled_date: string | null; // YYYY-MM-DD
  start_at: string | null; // ISO
  end_at: string | null; // ISO
  is_event: boolean;
  /** Ärendets nyckel, t.ex. "HIL-3" (saknas för möten och ärenden utan kund) */
  key?: string | null;
};

export type ProjectSummary = {
  id: string;
  name: string;
  code: string | null;
  status: "planerat" | "aktivt" | "pausat" | "avslutat";
  /** Rund projektikon (bild) */
  icon_url?: string | null;
  /** false = tid på projektet faktureras aldrig */
  billable?: boolean;
  /** false = kundens personer har ingen Support-flik och kan inte skapa supportärenden */
  support_enabled?: boolean;
};

/** Ett projekt med inställningarna i kugghjulet (bara admin ändrar dem). */
export type ProjectSettings = {
  billable: boolean;
  /** Kunden (och alla dess personer) har Support-fliken och kan skapa supportärenden */
  support_enabled: boolean;
  status: ProjectSummary["status"];
  owner_id: string | null;
  project_manager_id: string | null;
  /** Sprintar eller löpande arbete */
  work_mode: "sprint" | "continuous";
  drive_folder_id: string | null;
  drive_folder_name: string | null;
  /** Timpris i kr (null = inget satt) */
  hourly_rate: number | null;
  /** Budget i kr (null = ingen budget satt). Kan överskridas – syns i statistiken. */
  budget: number | null;
};

/** Underprojekt för fakturering och tidrapportering, t.ex. "Bolån" och "Retainer". */
export type Subproject = {
  id: string;
  project_id: string;
  name: string;
  active: boolean;
  /** Eget timpris (null = ärver projektets timpris) */
  hourly_rate: number | null;
  /** Egen budget i kr (null = ingen) */
  budget: number | null;
};

export type ProjectTask = {
  id: string;
  key: string | null; // t.ex. "HIL-3"
  title: string;
  status: Task["status"];
  assignee_name: string | null;
  due_date: string | null;
};

export type Project = ProjectSummary & ProjectSettings;

/** En kolumn i brädvyn. I "alla projekt" slås kolumner med samma namn ihop. */
export type BoardColumn = {
  key: string;
  name: string;
  task_status: Task["status"] | null;
  /** Riktigt kolumn-id per projekt-id */
  byProject: Record<string, string>;
};

export type Priority = "low" | "medium" | "high";

export type BoardCard = {
  id: string;
  key: string | null; // "HIL-3" eller Jira-nyckel
  title: string;
  project_id: string;
  board_column_id: string;
  sort_order: number;
  /** Ordning i projektets ärendelista (dra upp/ner) */
  list_order: number | null;
  /** Löpande kunder: ärendet ligger i backloggen, inte på brädet */
  in_backlog?: boolean;
  status: Task["status"];
  source: Task["source"];
  estimate_hours: number | null;
  due_date: string | null; // YYYY-MM-DD
  assignee_id: string | null;
  assignee_name: string | null;
  epic_id: string | null;
  epic_name: string | null;
  /** När den tilldelade personen senast öppnade ärendet (null = inte sett) */
  assignee_seen_at: string | null;
  /** Summa registrerad tid (alla personer) i timmar */
  time_spent: number;
  sprint_id: string | null;
  priority: Priority;
  ai_generated: boolean;
  /** Estimatet är Claudes förslag (visas med en liten ikon tills någon ändrar det) */
  estimate_by_ai?: boolean;
  /** Deluppgifter: antal, antal klara och summa estimat */
  /** Deluppgifter: antal, klara, estimat och registrerad tid (spent) */
  subtasks: { total: number; done: number; hours: number; spent?: number };
  /** När ärendet skapades (ISO) och antal kommentarer – visas i tabellvyn */
  created_at?: string;
  comment_count?: number;
  /** Supportärende från en kund (null/saknas = vanligt ärende) */
  support?: SupportInfo | null;
};

/** Vad ett supportärende gäller – kunden väljer, supporten kan ändra. */
export type SupportType = "bugg" | "fraga" | "andring" | "incident" | "atkomst" | "ovrigt";

/** Supportdelen av ett ärende: typ, måltid (SLA) och tidsstämplar för statistiken. */
export type SupportInfo = {
  type: SupportType;
  /** När ärendet senast ska vara löst (ISO) */
  sla_due_at: string | null;
  first_response_at: string | null;
  started_at: string | null;
  resolved_at: string | null;
  /** Den som rapporterade (kund eller anställd) */
  reporter_id: string | null;
  reporter_name: string | null;
  reporter_is_customer: boolean;
  reporter_avatar: string | null;
  /** Länk till sidan där felet syns */
  url: string | null;
  /** Claudes motivering när ärendet sorterades (bara anställda ser den) */
  triage_note?: string | null;
};

export type Sprint = {
  id: string;
  name: string;
  starts_on: string; // YYYY-MM-DD
  ends_on: string | null;
};

/** Kort info om ett ärende (deluppgift, länkat ärende, sökträff). */
export type TaskRef = {
  id: string;
  key: string | null;
  title: string;
  status: Task["status"];
  assignee_id?: string | null;
  estimate_hours?: number | null;
};

export type ChecklistItem = { id: string; text: string; done: boolean; position: number };

export type Epic = {
  id: string;
  project_id: string;
  name: string;
  /** Nyckel ur EPIC_COLORS, t.ex. "blue" */
  color: string;
};

export type BoardView = {
  columns: BoardColumn[];
  cards: BoardCard[];
  epics: Epic[];
  /** Pågående sprint (bara när ett projekt är valt) */
  activeSprint: Sprint | null;
  /** Kommande sprint som ligger först (visas på brädet tills den startas) */
  plannedSprint?: Sprint | null;
  /** Antal sprintar projektet haft – för att föreslå namn på nästa */
  sprintCount: number;
  /** Ärendena i `cards` som ligger på brädet just nu (med includeClosedSprints innehåller `cards` alla) */
  onBoardIds: string[];
};

export type Person = {
  id: string;
  full_name: string | null;
  email: string | null;
  avatar_url?: string | null;
  /** "kund" = extern; tillhör ett enda projekt */
  user_type?: "anstalld" | "kund";
};

export type Attachment = {
  id: string;
  name: string;
  size: number | null;
  mime_type: string | null;
  url: string | null; // tillfällig nedladdningslänk
};

export type Comment = {
  id: string;
  body: string;
  created_at: string;
  author_id: string | null;
  author_name: string | null;
  attachments: Attachment[];
  reactions: Reaction[];
};

export const REACTION_EMOJIS = ["👍", "❤️", "🔥", "🎉"] as const;
export type Reaction = { emoji: string; count: number; mine: boolean; names: string[] };

/** Någon som har öppnat ett ärende, och när senast. */
export type TaskRead = { user_id: string; name: string | null; seen_at: string };

export type TaskDetail = {
  id: string;
  /** Kolumnen på brädet och registrerad tid – fyller i kortet när ärendet öppnas utanför en lista */
  board_column_id: string | null;
  time_spent: number;
  /** Releasen ärendet ingår i, och projektets releaser att välja bland */
  release_id: string | null;
  releases: { id: string; name: string; status: "unreleased" | "released" | "archived" }[];
  /** Brancher, pull requests och commits från GitHub som nämner nyckeln */
  git: import("@/lib/gitStatus").GitLink[];
  key: string | null;
  title: string;
  description: string | null;
  status: Task["status"];
  estimate_hours: number | null;
  due_date: string | null;
  assignee_id: string | null;
  assigned_by_name: string | null;
  assigned_at: string | null;
  epic_id: string | null;
  project_id: string | null;
  project_name: string | null;
  created_at: string;
  priority: Priority;
  figma_url: string | null;
  ai_generated: boolean;
  source: Task["source"];
  parent: TaskRef | null;
  subtasks: TaskRef[];
  checklist: ChecklistItem[];
  links: TaskRef[];
  comments: Comment[];
  /** Länkade Google Docs/Sheets */
  documents: TaskDocument[];
  sprint_id: string | null;
  /** Projektets aktiva sprint (för "Skicka till aktivt bräde") */
  active_sprint_id: string | null;
  /** Aktiva delprojekt – finns fler än ett måste man välja vilket vid tidregistrering */
  subprojects: Subproject[];
  /** Det aktiva delprojekt du senast registrerade tid på hos kunden – förväljs vid nästa registrering */
  last_subproject_id: string | null;
  /** Vilka som har öppnat ärendet (inte du själv) */
  reads: TaskRead[];
  /** Kolumnerna på projektets bräde – det man kan välja som status */
  columns: StatusColumn[];
  /** Din löpande klocka på det här ärendet, om du har startat en (null = ingen) */
  active_timer: TaskTimerState | null;
  /** Supportinfo om ärendet är ett supportärende */
  support: SupportInfo | null;
  /** Vem som skapade ärendet (för historikens första rad) */
  created_by_name: string | null;
  created_by_avatar: string | null;
  /** Ändringar på ärendet, äldst först (tom för kunder) */
  history: TaskEvent[];
  /** Följer du ärendet (får aviseringar om kommentarer och ändringar)? */
  watching: boolean;
  /** Alla som följer ärendet */
  watchers: { id: string; name: string | null }[];
};

/** En ändring i ärendets historik. Värdena är text: namn, kolumnnamn, datum (YYYY-MM-DD) eller timmar. */
export type TaskEvent = {
  id: number;
  field: "status" | "assignee" | "priority" | "due_date" | "estimate" | "epic" | "sprint" | "backlog" | "title" | "description";
  old_value: string | null;
  new_value: string | null;
  actor_name: string | null;
  created_at: string;
};

/** Status för en löpande klocka: hur mycket tid som är sparad sen innan, och om den tickar just nu. */
export type TaskTimerState = {
  status: "running" | "paused";
  /** ISO – när den senaste löpningen startade. null när pausad. */
  started_at: string | null;
  /** Sekunder sparade från tidigare löpningar (före `started_at`) */
  accumulated_seconds: number;
};

/** En löpande klocka med info om vilket ärende den gäller – för listan i Tidrapportering. */
export type ActiveTimer = TaskTimerState & {
  task_id: string;
  task_key: string | null;
  task_title: string;
  project_id: string | null;
};

export type StatusColumn = { id: string; name: string; task_status: Task["status"] | null };

export type TaskDocument = { id: string; title: string; url: string; kind: "doc" | "sheet" | "slides" | "other" };
