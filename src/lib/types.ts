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
