export type AppRole = "admin" | "projektledare" | "medarbetare" | "ekonomi";

export type Profile = {
  id: string;
  full_name: string | null;
  email: string | null;
  role: AppRole;
};

export type Task = {
  id: string;
  title: string;
  status: "inbox" | "todo" | "in_progress" | "done";
  source: "manual" | "jira" | "gmail" | "calendar" | "severa";
  scheduled_date: string | null; // YYYY-MM-DD
  start_at: string | null; // ISO
  end_at: string | null; // ISO
  is_event: boolean;
};

export type BoardSummary = {
  id: string;
  name: string;
  project_name: string | null;
};

export type BoardColumn = {
  id: string;
  name: string;
  position: number;
  task_status: Task["status"] | null;
};

export type BoardCard = {
  id: string;
  title: string;
  board_column_id: string;
  sort_order: number;
  status: Task["status"];
  source: Task["source"];
  jira_issue_key: string | null;
  estimate_hours: number | null;
  due_date: string | null; // YYYY-MM-DD
  assignee_name: string | null;
};

export type Board = BoardSummary & {
  columns: BoardColumn[];
  cards: BoardCard[];
};
