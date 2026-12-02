import { connection } from "next/server";
import { Calendar, Mail, Inbox } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { getWeekTasks } from "@/lib/data/tasks";
import { addDays, isoWeekNumber, startOfWeek, toISODate } from "@/lib/week";
import type { Task } from "@/lib/types";

export const metadata = { title: "Veckoplan · Workhub" };

const START_HOUR = 8;
const END_HOUR = 17;
const HOUR_PX = 64;
const DAY_NAMES = ["Mån", "Tis", "Ons", "Tor", "Fre"];
const SOURCE_LABEL: Record<Task["source"], string> = {
  manual: "",
  jira: "Jira",
  gmail: "Gmail",
  calendar: "Kalender",
  severa: "Severa",
};

export default async function VeckoplanPage() {
  await connection(); // rendera vid varje besök, så "idag" alltid stämmer
  const today = new Date();
  const weekStart = startOfWeek(today);
  const days = DAY_NAMES.map((name, i) => ({ name, date: addDays(weekStart, i) }));
  const tasks = await getWeekTasks(weekStart);
  const todayISO = toISODate(today);
  const todayTasks = tasks.filter((t) => t.scheduled_date === todayISO && t.status !== "done");

  const eyebrow = today.toLocaleDateString("sv-SE", { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="flex h-full flex-col px-10 py-10">
      <PageHeader
        eyebrow={eyebrow}
        title={`Vecka ${isoWeekNumber(today)}`}
        actions={
          <>
            <Chip icon={<Inbox size={14} />} label="Inbox" count={0} />
            <Chip icon={<Mail size={14} />} label="Gmail" count={0} />
            <Chip icon={<Calendar size={14} />} label="Google Kalender" />
          </>
        }
      />

      <div className="flex min-h-0 flex-1 gap-4">
        {/* Veckogrid */}
        <div className="min-w-0 flex-1 overflow-auto rounded-xl border border-line bg-surface">
          <div className="grid min-w-[760px] grid-cols-[56px_repeat(5,1fr)]">
            {/* Rubrikrad */}
            <div className="sticky top-0 z-10 border-b border-line bg-surface" />
            {days.map((d) => {
              const isToday = toISODate(d.date) === todayISO;
              return (
                <div
                  key={d.name}
                  className={`sticky top-0 z-10 border-b border-l border-line px-3 py-2 ${isToday ? "bg-primary-soft" : "bg-surface"}`}
                >
                  <div className="text-[11px] uppercase tracking-wider text-muted">{d.name}</div>
                  <div className={`text-base font-medium ${isToday ? "text-primary" : ""}`}>{d.date.getDate()}</div>
                </div>
              );
            })}

            {/* Tasks utan tid */}
            <div className="border-b border-line px-2 py-2 text-right text-[11px] text-muted">ej tid</div>
            {days.map((d) => (
              <div key={d.name} className="space-y-1.5 border-b border-l border-line p-2">
                {tasks
                  .filter((t) => t.scheduled_date === toISODate(d.date) && !t.start_at)
                  .map((t) => (
                    <TaskCard key={t.id} task={t} />
                  ))}
              </div>
            ))}

            {/* Tidsaxel */}
            <div className="relative" style={{ height: (END_HOUR - START_HOUR) * HOUR_PX }}>
              {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
                <div key={i} className="absolute right-2 text-[11px] text-muted" style={{ top: i * HOUR_PX + 4 }}>
                  {String(START_HOUR + i).padStart(2, "0")}:00
                </div>
              ))}
            </div>
            {days.map((d) => (
              <div key={d.name} className="relative border-l border-line">
                {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
                  <div key={i} className="border-b border-line/70" style={{ height: HOUR_PX }} />
                ))}
                {tasks
                  .filter((t) => t.scheduled_date === toISODate(d.date) && t.start_at)
                  .map((t) => {
                    const start = new Date(t.start_at!);
                    const end = t.end_at ? new Date(t.end_at) : new Date(start.getTime() + 3600000);
                    const top = (start.getHours() + start.getMinutes() / 60 - START_HOUR) * HOUR_PX;
                    const height = Math.max(((end.getTime() - start.getTime()) / 3600000) * HOUR_PX, 28);
                    return (
                      <div key={t.id} className="absolute inset-x-1.5" style={{ top: top + 2, height: height - 4 }}>
                        <TaskCard task={t} timed start={start} end={end} />
                      </div>
                    );
                  })}
              </div>
            ))}
          </div>
        </div>

        {/* Gör idag */}
        <aside className="hidden w-64 shrink-0 flex-col rounded-xl border border-line bg-surface xl:flex">
          <div className="border-b border-line px-4 py-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-muted">Gör idag</div>
            <div className="mt-0.5">{todayTasks.length} tasks</div>
          </div>
          <div className="flex-1 space-y-1.5 p-3">
            {todayTasks.length === 0 ? (
              <p className="pt-6 text-center text-muted">Inga tasks för idag.</p>
            ) : (
              todayTasks.map((t) => <TaskCard key={t.id} task={t} />)
            )}
          </div>
          <p className="border-t border-line px-4 py-3 text-xs text-muted">Dra en task till kalendern för att planera.</p>
        </aside>
      </div>
    </div>
  );
}

function Chip({ icon, label, count }: { icon: React.ReactNode; label: string; count?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-xs text-ink-2">
      {icon}
      {label}
      {count !== undefined && <span className="text-ink">{count}</span>}
    </span>
  );
}

function TaskCard({ task, timed, start, end }: { task: Task; timed?: boolean; start?: Date; end?: Date }) {
  const done = task.status === "done";
  const fmt = (d: Date) => d.toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit" });
  const tone = done
    ? "border-transparent bg-subtle text-muted"
    : task.is_event
      ? "border-transparent bg-leaf-300/60"
      : "border-leaf-300 bg-leaf-100";

  return (
    <div className={`flex items-start gap-2 overflow-hidden rounded-md border px-2 py-1.5 text-xs ${timed ? "h-full" : ""} ${tone}`}>
      <input type="checkbox" defaultChecked={done} className="mt-0.5 shrink-0 accent-primary" aria-label="Klar" />
      <div className="min-w-0">
        <div className={`leading-snug ${done ? "line-through" : "font-medium"}`}>{task.title}</div>
        {timed && start && end && (
          <div className="mt-0.5 text-[11px] text-muted">
            {fmt(start)}–{fmt(end)}
            {task.source !== "manual" && ` · ${SOURCE_LABEL[task.source]}`}
          </div>
        )}
      </div>
    </div>
  );
}
