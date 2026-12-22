/**
 * Allt som webbläsaren hämtar i efterhand, med read() i src/lib/read.ts. Funktionerna bor kvar bland övriga
 * serveråtgärder; här står bara vilka som får anropas den här vägen. Reglerna:
 *  · Den läser med användarens egen inloggning och kollar själv vem som frågar – som en serveråtgärd.
 *  · Den ritar inte om sidan. Måste den det (Claudes jobb nederst) kör anroparen router.refresh() efteråt.
 *  · Den ändrar inget som användaren sparar. Sådant går som serveråtgärd genom safeAction, i tur och ordning.
 */
import { askHilltop } from "@/lib/actions/askHilltop";
import { ensureInvoiceSummary } from "@/lib/actions/billing";
import { getCreateOptions } from "@/lib/actions/create";
import { getDaySummary } from "@/lib/actions/daySummary";
import { checkFortnoxCustomer, findFortnoxCustomers } from "@/lib/actions/fortnox";
import { autoTaskFromMail } from "@/lib/actions/inbox";
import { busyRooms, checkAvailability, listMeetingRooms, loadMeeting, nextMeet } from "@/lib/actions/meetings";
import { loadNotesPanel } from "@/lib/actions/notes";
import { getNewNotifications } from "@/lib/actions/notifications";
import { getPlannable, importMeetings, loadWeekEvents } from "@/lib/actions/planner";
import { getQuickTimeOptions } from "@/lib/actions/quickTime";
import { refreshReleaseNotes } from "@/lib/actions/releases";
import { getRecentHits, searchEverything } from "@/lib/actions/search";
import { getReminderStatus } from "@/lib/actions/settings";
import { getSprintPrep } from "@/lib/actions/sprintPrep";
import { getSprintReport } from "@/lib/actions/sprints";
import { loadActivities } from "@/lib/actions/prospects";
import { getMyTimers, getProjectColumns, getTaskDetail, markTaskSeen, resolveTaskKeys, searchTasks } from "@/lib/actions/tasks";
import { getWeekGoalStatus } from "@/lib/actions/weekGoal";

/** Svaret skickas som text (JSON). Datum, Map och Set skulle bli fel på vägen – då säger kompilatorn ifrån här. */
type Sendable = string | number | boolean | null | undefined | void | Sendable[] | { [key: string]: Sendable };

export const READS = {
  // Ärenden
  getTaskDetail,
  markTaskSeen,
  getMyTimers,
  getProjectColumns,
  searchTasks,
  resolveTaskKeys,
  // Prospekt
  loadActivities,
  // Sök, skapa och anteckningar
  searchEverything,
  getRecentHits,
  getCreateOptions,
  loadNotesPanel,
  // Sprintar
  getSprintPrep,
  getSprintReport,
  // Tid
  getQuickTimeOptions,
  getReminderStatus,
  getWeekGoalStatus,
  // Veckoplan och möten (Google Kalender)
  getPlannable,
  loadWeekEvents,
  importMeetings,
  loadMeeting,
  listMeetingRooms,
  checkAvailability,
  busyRooms,
  nextMeet,
  // Notiser i skrivbordsappen
  getNewNotifications,
  // Fortnox
  findFortnoxCustomers,
  checkFortnoxCustomer,
  // Claudes jobb tar flera sekunder: här håller de inte upp det du sparar
  askHilltop,
  getDaySummary,
  ensureInvoiceSummary,
  autoTaskFromMail,
  refreshReleaseNotes,
} satisfies Record<string, (...args: never[]) => Promise<Sendable>>;

export type Reads = typeof READS;
