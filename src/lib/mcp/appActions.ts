/**
 * Claude-kopplingens väg till ALLT i appen: varje server action användaren kan använda finns här och körs som
 * användaren (asUser), så RLS, triggers och actionens egna behörighetskontroller gäller precis som i appen.
 * Undantag: inloggning, lösenord, API-nycklar, utvecklarverktyg och interna hjälpfunktioner.
 *
 * Ny server action i appen? Lägg till den i ACTIONS nedan i samma ändring.
 */
import type { McpContext } from "./access";
import { asUser } from "./asUser";
import { customerActionError } from "./customerGuard";
import { createClient } from "@/lib/supabase/server";

import * as kunder from "@/app/(app)/kunder/actions";
import * as braden from "@/app/(app)/braden/actions";
import * as absence from "@/lib/actions/absence";
import * as timezone from "@/lib/actions/timezone";
import * as fortnox from "@/lib/actions/fortnox";
import * as prospects from "@/lib/actions/prospects";
import * as search from "@/lib/actions/search";
import * as notifications from "@/lib/actions/notifications";
import * as inbox from "@/lib/actions/inbox";
import * as allocation from "@/lib/actions/allocation";
import * as locale from "@/lib/actions/locale";
import * as settings from "@/lib/actions/settings";
import * as extras from "@/lib/actions/projectExtras";
import * as sprintPrep from "@/lib/actions/sprintPrep";
import * as releases from "@/lib/actions/releases";
import * as notes from "@/lib/actions/notes";
import * as daySummary from "@/lib/actions/daySummary";
import * as meetings from "@/lib/actions/meetings";
import * as users from "@/lib/actions/users";
import * as create from "@/lib/actions/create";
import * as billing from "@/lib/actions/billing";
import * as tasks from "@/lib/actions/tasks";
import * as support from "@/lib/actions/support";
import * as sprints from "@/lib/actions/sprints";
import * as quickTime from "@/lib/actions/quickTime";
import * as planner from "@/lib/actions/planner";
import * as weekGoal from "@/lib/actions/weekGoal";
import * as rooms from "@/lib/actions/rooms";

type ToolResult = { text: string; isError?: boolean };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyFn = (...args: any[]) => Promise<unknown>;
type Action = { area: string; does: string; params: string[]; fn: AnyFn };

const a = (area: string, does: string, params: string[], fn: AnyFn): Action => ({ area, does, params, fn });

const ID = (what: string) => `${what}: id (från find)`;
const DATE = (what: string) => `${what}: YYYY-MM-DD`;

/** Alla funktioner. Parametrarna skickas i den här ordningen; objekt beskrivs med sina fält. */
const ACTIONS: Record<string, Action> = {
  // ---------------------------------------------------------------- kunder
  renameProject: a("Kunder", "Byter namn på en kund", [ID("projectId"), "name"], kunder.renameProject),
  updateProjectSettings: a(
    "Kunder",
    "Ändrar kundens inställningar (admin)",
    [ID("projectId"), "patch: { billable?, support_enabled?, status?: 'aktivt'|'pausat', project_manager_id?, work_mode?: 'sprint'|'continuous', hourly_rate? }"],
    kunder.updateProjectSettings,
  ),
  updateProjectCode: a("Kunder", "Byter kundens nyckel, 2–3 tecken, t.ex. ACM (admin)", [ID("projectId"), "code"], kunder.updateProjectCode),
  setProjectDriveFolder: a("Kunder", "Kopplar en Google Drive-mapp (länk eller id, tom = koppla bort)", [ID("projectId"), "folder"], kunder.setProjectDriveFolder),
  createSubproject: a("Kunder", "Skapar ett delprojekt (admin)", [ID("projectId"), "name"], kunder.createSubproject),
  updateSubproject: a(
    "Kunder",
    "Ändrar ett delprojekt (admin)",
    [ID("projectId"), ID("subprojectId"), "change: { name?, active?, hourly_rate?, budget? }"],
    kunder.updateSubproject,
  ),
  deleteSubproject: a("Kunder", "Tar bort ett delprojekt (admin)", [ID("projectId"), ID("subprojectId")], kunder.deleteSubproject),
  setProjectIcon: a("Kunder", "Sätter kundens ikon (bild-URL, null = ta bort)", [ID("projectId"), "url"], kunder.setProjectIcon),
  setProjectStar: a("Kunder", "Stjärnmärker kunden i menyn", [ID("projectId"), "starred: boolean"], kunder.setProjectStar),
  addProjectMember: a("Kunder", "Lägger till en medlem", [ID("projectId"), ID("userId")], extras.addProjectMember),
  removeProjectMember: a("Kunder", "Tar bort en medlem", [ID("projectId"), ID("userId")], extras.removeProjectMember),
  addProjectDocument: a("Kunder", "Lägger till en länk under Dokument", [ID("projectId"), "title", "url (https://)"], extras.addProjectDocument),
  deleteProjectDocument: a("Kunder", "Tar bort en länk under Dokument", [ID("projectId"), ID("documentId")], extras.deleteProjectDocument),
  getCreateOptions: a("Kunder", "Kunder, personer och epics du kan välja när du skapar något", [], create.getCreateOptions),

  // ---------------------------------------------------------------- ärenden
  createProjectTask: a(
    "Ärenden",
    "Skapar ett ärende hos en kund",
    [ID("projectId"), "input: { title, assignee_id: id|null, estimate_hours: number|null, description?, epic_id?, in_backlog? }"],
    extras.createProjectTask,
  ),
  createCard: a("Ärenden", "Skapar ett kort i en kolumn på brädet", [ID("columnId"), "title", "extra?: { assignee_id?, estimate_hours? }"], braden.createCard),
  moveCard: a("Ärenden", "Flyttar ett kort till en kolumn (orderedIds = kolumnens kort i ny ordning)", [ID("taskId"), ID("columnId"), "orderedIds: id[]"], braden.moveCard),
  moveTaskToColumn: a("Ärenden", "Flyttar ett ärende till en kolumn på brädet", [ID("taskId"), ID("columnId")], tasks.moveTaskToColumn),
  getProjectColumns: a("Ärenden", "Brädets kolumner för en kund", [ID("projectId")], tasks.getProjectColumns),
  getTaskDetail: a("Ärenden", "Allt om ett ärende", [ID("taskId")], tasks.getTaskDetail),
  updateTask: a(
    "Ärenden",
    "Ändrar ett ärende",
    [ID("taskId"), "patch: { title?, description?, assignee_id?, estimate_hours?, epic_id?, priority?: 'low'|'medium'|'high', due_date?, figma_url? }"],
    tasks.updateTask,
  ),
  deleteTask: a("Ärenden", "Tar bort ett ärende", [ID("taskId")], tasks.deleteTask),
  reorderTasks: a("Ärenden", "Sorterar om ärenden i listan", [ID("projectId"), "changes: { id, list_order }[]"], tasks.reorderTasks),
  addComment: a("Ärenden", "Skriver en kommentar (mentionIds = personer som nämns)", [ID("taskId"), "body", "files: [] (tom)", "mentionIds?: id[]"], tasks.addComment),
  toggleReaction: a("Ärenden", "Reagerar med emoji på en kommentar", [ID("commentId"), "emoji", "on: boolean"], tasks.toggleReaction),
  createSubtask: a("Ärenden", "Skapar en deluppgift", [ID("parentTaskId"), "input: { title, assignee_id: id|null, estimate_hours: number|null }"], tasks.createSubtask),
  setSubtaskDone: a("Ärenden", "Bockar av en deluppgift", [ID("taskId"), "done: boolean"], tasks.setSubtaskDone),
  addChecklistItem: a("Ärenden", "Lägger till en punkt i checklistan", [ID("taskId"), "text"], tasks.addChecklistItem),
  updateChecklistItem: a("Ärenden", "Ändrar/bockar av en punkt", [ID("checklistItemId"), "change: { done?, text? }"], tasks.updateChecklistItem),
  deleteChecklistItem: a("Ärenden", "Tar bort en punkt", [ID("checklistItemId")], tasks.deleteChecklistItem),
  linkTasks: a("Ärenden", "Länkar två ärenden", [ID("taskId"), ID("otherTaskId")], tasks.linkTasks),
  unlinkTasks: a("Ärenden", "Tar bort länken mellan två ärenden", [ID("taskId"), ID("otherTaskId")], tasks.unlinkTasks),
  addTaskDocument: a("Ärenden", "Lägger till en länk på ett ärende", [ID("taskId"), "url", "title?"], tasks.addTaskDocument),
  deleteTaskDocument: a("Ärenden", "Tar bort en länk från ett ärende", [ID("taskDocumentId")], tasks.deleteTaskDocument),
  setTaskWatching: a("Ärenden", "Följer/slutar följa ett ärende", [ID("taskId"), "on: boolean"], tasks.setTaskWatching),
  searchTasks: a("Ärenden", "Söker ärenden", ["query", "excludeId?", "projectId?"], tasks.searchTasks),
  createEpic: a("Ärenden", "Skapar en epic", [ID("projectId"), "name", "color?: gray|blue|teal|green|yellow|orange|red|pink|purple"], tasks.createEpic),
  updateEpic: a("Ärenden", "Ändrar en epic", [ID("epicId"), "change: { name?, color? }"], tasks.updateEpic),
  deleteEpic: a("Ärenden", "Tar bort en epic", [ID("epicId")], tasks.deleteEpic),
  setTaskBacklog: a("Ärenden", "Löpande kund: flyttar ärendet till/från backloggen", [ID("projectId"), ID("taskId"), "inBacklog: boolean"], extras.setTaskBacklog),
  setTaskSprint: a("Ärenden", "Flyttar ärendet till en sprint (null = backlog)", [ID("projectId"), ID("taskId"), "sprintId|null"], extras.setTaskSprint),
  setTaskRelease: a("Ärenden", "Kopplar ärendet till en release (null = ingen)", [ID("taskId"), "releaseId|null"], releases.setTaskRelease),
  createSuggestedTask: a("Ärenden", "Skapar ett föreslaget ärende från dagssammanfattningen", [ID("projectId"), "title"], daySummary.createSuggestedTask),

  // ---------------------------------------------------------------- timer och tid
  startTaskTimer: a("Tid", "Startar timern på ett ärende", [ID("taskId")], tasks.startTaskTimer),
  pauseTaskTimer: a("Tid", "Pausar timern", [ID("taskId")], tasks.pauseTaskTimer),
  stopTaskTimer: a("Tid", "Stoppar timern och rapporterar tiden", [ID("taskId"), "subprojectId?"], tasks.stopTaskTimer),
  discardTaskTimer: a("Tid", "Slänger timern utan att rapportera", [ID("taskId")], tasks.discardTaskTimer),
  getMyTimers: a("Tid", "Mina igång-timrar", [], tasks.getMyTimers),
  quickLogTime: a("Tid", "Rapporterar tid direkt på ett ärende", [ID("taskId"), "hours", "subprojectId?"], tasks.quickLogTime),
  createTimeEntry: a(
    "Tid",
    "Rapporterar tid",
    ["input: { date, projectId, taskId: id|null, subprojectId?, hours (kvartar), comment, workTypeId: id|null }"],
    planner.createTimeEntry,
  ),
  updateTimeEntry: a("Tid", "Ändrar en tidrapport", [ID("timeEntryId"), "input: (som createTimeEntry)"], planner.updateTimeEntry),
  deleteTimeEntry: a("Tid", "Tar bort en tidrapport", [ID("timeEntryId")], planner.deleteTimeEntry),
  approveTime: a(
    "Tid",
    "Godkänner ett tidsförslag",
    [ID("timeEntryId"), "input: { hours, projectId?, taskId?, subprojectId?, workTypeId? }"],
    planner.approveTime,
  ),
  dismissTime: a("Tid", "Tar bort ett tidsförslag", [ID("timeEntryId")], planner.dismissTime),
  importMeetings: a("Tid", "Hämtar in nya kalendermöten som tidsförslag (true om det kom något nytt)", [], planner.importMeetings),
  getQuickTimeOptions: a("Tid", "Val för snabb tidrapportering (kunder, delprojekt, arbetstyper)", [], quickTime.getQuickTimeOptions),
  getWeekGoalStatus: a("Tid", "Veckans mål: rapporterat mot förväntat", [DATE("date?")], weekGoal.getWeekGoalStatus),
  getReminderStatus: a("Tid", "Påminnelse om tidrapportering för en dag", [DATE("date")], settings.getReminderStatus),
  getDaySummary: a("Tid", "Sammanfattning av en dag (vad du gjort, förslag)", [DATE("date")], daySummary.getDaySummary),

  // ---------------------------------------------------------------- veckoplan
  loadWeekEvents: a("Veckoplan", "Veckans möten och planerat (veckans måndag)", [DATE("weekStart")], planner.loadWeekEvents),
  getPlannable: a("Veckoplan", "Saker som kan planeras in", [], planner.getPlannable),
  createPlannedTask: a(
    "Veckoplan",
    "Lägger in något nytt i veckoplanen (start_at/end_at som ISO-tider)",
    ["input: { title, projectId: id|null, date, start_at, end_at, todoId? }"],
    planner.createPlannedTask,
  ),
  scheduleExisting: a(
    "Veckoplan",
    "Planerar in ett befintligt ärende eller en snabbuppgift",
    ["input: { kind: 'todo'|'task', id, date, start_at, end_at }"],
    planner.scheduleExisting,
  ),
  resizePlannedTask: a("Veckoplan", "Ändrar sluttiden på ett inplanerat ärende", [ID("taskId"), "endAt: ISO-tid"], planner.resizePlannedTask),
  setPlannerDone: a(
    "Veckoplan",
    "Bockar av något i veckoplanen (skapar tidsförslag)",
    ["item: { kind: 'task', taskId } | { kind: 'event', eventId, title, date, start_at, end_at }", "done: boolean", DATE("registerDate?")],
    planner.setPlannerDone,
  ),

  // ---------------------------------------------------------------- möten
  sendMeetingInvite: a(
    "Möten",
    "Bokar möte och skickar inbjudan",
    ["input: { title, date, start: 'HH:MM', end: 'HH:MM', attendees: e-post[], description, online: boolean, location, room?: rum-objekt från listMeetingRooms }"],
    meetings.sendMeetingInvite,
  ),
  loadMeeting: a("Möten", "Detaljer om ett möte", ["eventId"], meetings.loadMeeting),
  updateMeeting: a("Möten", "Ändrar ett möte", ["eventId", "input: (som sendMeetingInvite)"], meetings.updateMeeting),
  cancelMeeting: a("Möten", "Ställer in ett möte", ["eventId"], meetings.cancelMeeting),
  listMeetingRooms: a("Möten", "Mötesrum", [], meetings.listMeetingRooms),
  checkAvailability: a("Möten", "Vilka som är upptagna en viss tid", ["input: { date, start, end, attendees: e-post[], roomId? }"], meetings.checkAvailability),
  busyRooms: a("Möten", "Vilka rum som är upptagna", ["input: { date, start, end, roomIds: id[] }"], meetings.busyRooms),
  nextMeet: a("Möten", "Nästa möte med Meet-länk", [], meetings.nextMeet),
  respondToInvite: a("Möten", "Svarar på en kalenderinbjudan", ["eventId", "response: accepted|tentative|declined"], inbox.respondToInvite),
  syncRoomsNow: a("Möten", "Hämtar mötesrummen från Google igen (admin)", [], rooms.syncRoomsNow),

  // ---------------------------------------------------------------- inbox och snabbuppgifter
  getNotifications: a("Inbox", "Mina notiser", [], notifications.getNotifications),
  markNotificationsRead: a("Inbox", "Markerar notiser som lästa (utan id: alla)", ["notificationId?"], notifications.markNotificationsRead),
  deleteNotifications: a("Inbox", "Tar bort notiser", ["ids: id[]"], notifications.deleteNotifications),
  saveInboxPrefs: a("Inbox", "Vilka typer som inte ska synas i Inbox", ["off: string[]"], inbox.saveInboxPrefs),
  markInboxSeen: a("Inbox", "Markerar ett mejl som sett", ["mailId"], inbox.markInboxSeen),
  hideInboxItem: a("Inbox", "Döljer ett mejl i Inbox", ["mailId"], inbox.hideInboxItem),
  createTaskFromMail: a(
    "Inbox",
    "Skapar ärende av ett mejl",
    ["input: { messageId, title, projectId: id|null, assigneeId: id|null, plan?: { date, start_at, end_at } }"],
    inbox.createTaskFromMail,
  ),
  autoTaskFromMail: a("Inbox", "Låter Hilltop föreslå ärende från ett mejl", ["messageId"], inbox.autoTaskFromMail),
  addInboxTodo: a("Snabbuppgifter", "Lägger till en snabbuppgift", ["title", "extra?: { description?, estimate_hours? }"], inbox.addInboxTodo),
  setInboxTodoDone: a("Snabbuppgifter", "Bockar av en snabbuppgift", [ID("quickTaskId"), "done: boolean"], inbox.setInboxTodoDone),
  deleteInboxTodo: a("Snabbuppgifter", "Tar bort en snabbuppgift", [ID("quickTaskId")], inbox.deleteInboxTodo),
  moveInboxTodo: a("Snabbuppgifter", "Flyttar en snabbuppgift i listan (position: tal mellan grannarnas, lägst först)", [ID("quickTaskId"), "position: number"], inbox.moveInboxTodo),
  planInboxTodo: a("Snabbuppgifter", "Gör om en snabbuppgift till ett ärende hos en kund", [ID("quickTaskId"), ID("projectId")], inbox.planInboxTodo),

  // ---------------------------------------------------------------- sprintar och releaser
  planNextSprint: a("Sprintar", "Planerar nästa sprint", [ID("projectId"), "name", DATE("endsOn|null")], extras.planNextSprint),
  updatePlannedSprint: a("Sprintar", "Ändrar en planerad sprint", [ID("sprintId"), "change: { name?, ends_on? }"], extras.updatePlannedSprint),
  deletePlannedSprint: a("Sprintar", "Tar bort en planerad sprint", [ID("projectId"), ID("sprintId")], extras.deletePlannedSprint),
  getSprintPrep: a("Sprintar", "Underlag för att planera nästa sprint", [ID("projectId")], sprintPrep.getSprintPrep),
  saveSprintPrep: a("Sprintar", "Sparar sprintplaneringen", [ID("projectId"), "sprintId|null", "name", DATE("endsOn|null"), "taskIds: id[]"], sprintPrep.saveSprintPrep),
  startSprint: a("Sprintar", "Startar en sprint (sprintId = planerad sprint)", [ID("projectId"), "name", DATE("endsOn|null"), "sprintId?"], sprints.startSprint),
  closeSprint: a("Sprintar", "Stänger en sprint", [ID("sprintId")], sprints.closeSprint),
  getSprintReport: a("Sprintar", "Rapport för en stängd sprint", [ID("sprintId")], sprints.getSprintReport),
  createRelease: a(
    "Releaser",
    "Skapar en release",
    [ID("projectId"), "input: { name, release_date?, description?, notes?, taskIds?: id[] }"],
    releases.createRelease,
  ),
  updateRelease: a(
    "Releaser",
    "Ändrar en release",
    [ID("releaseId"), "patch: { name?, description?, notes?, start_date?, release_date?, status?: unreleased|released|archived }"],
    releases.updateRelease,
  ),
  refreshReleaseNotes: a("Releaser", "Skriver om release notes från ärendena", [ID("releaseId")], releases.refreshReleaseNotes),
  markReleased: a("Releaser", "Markerar som släppt", [ID("releaseId")], releases.markReleased),
  deleteRelease: a("Releaser", "Tar bort en release", [ID("releaseId")], releases.deleteRelease),

  // ---------------------------------------------------------------- anteckningar
  loadNotesPanel: a("Anteckningar", "Mina anteckningar", [], notes.loadNotesPanel),
  createNote: a("Anteckningar", "Skriver en anteckning", ["input: { body, projectId: id|null, shared: boolean, mentions: id[] }"], notes.createNote),
  updateNote: a("Anteckningar", "Ändrar en anteckning", [ID("noteId"), "body", "mentions: id[]", "newlyMentioned: id[]"], notes.updateNote),
  setNoteShared: a("Anteckningar", "Delar/slutar dela med projektet", [ID("noteId"), "shared: boolean"], notes.setNoteShared),
  deleteNote: a("Anteckningar", "Tar bort en anteckning", [ID("noteId")], notes.deleteNote),

  // ---------------------------------------------------------------- frånvaro
  requestAbsence: a(
    "Frånvaro",
    "Ansöker om frånvaro",
    ["input: { kind: semester|ledighet|foraldraledighet|vab|sjuk, startDate, endDate, hoursPerDay: number|null, note }"],
    absence.requestAbsence,
  ),
  cancelAbsence: a("Frånvaro", "Avbokar frånvaro", [ID("absenceId")], absence.cancelAbsence),
  decideAbsence: a("Frånvaro", "Godkänner/nekar en ansökan", [ID("absenceId"), "approve: boolean", "reason?"], absence.decideAbsence),

  // ---------------------------------------------------------------- prospekt
  createProspect: a("Prospekt", "Lägger till ett prospekt", ["name", "status?: ny|kontaktad|mote|offert|vunnen|forlorad"], prospects.createProspect),
  updateProspect: a(
    "Prospekt",
    "Ändrar ett prospekt",
    [ID("prospectId"), "patch: { name?, status?, owner_id?, value?, website?, description?, next_step?, follow_up_on? }"],
    prospects.updateProspect,
  ),
  moveProspect: a("Prospekt", "Flyttar till en status (orderedIds = kolumnens ordning)", [ID("prospectId"), "status", "orderedIds: id[]"], prospects.moveProspect),
  deleteProspect: a("Prospekt", "Tar bort ett prospekt", [ID("prospectId")], prospects.deleteProspect),
  saveContact: a("Prospekt", "Sparar en kontaktperson (med id = ändra)", [ID("prospectId"), "contact: { id?, name, title, email, phone }", "position?"], prospects.saveContact),
  deleteContact: a("Prospekt", "Tar bort en kontaktperson", [ID("prospectId"), ID("contactId")], prospects.deleteContact),
  loadActivities: a("Prospekt", "Aktiviteter på ett prospekt", [ID("prospectId")], prospects.loadActivities),
  addActivity: a("Prospekt", "Loggar en aktivitet", [ID("prospectId"), "kind: anteckning|samtal|mejl|mote|offert", "body"], prospects.addActivity),
  deleteActivity: a("Prospekt", "Tar bort en aktivitet", [ID("activityId")], prospects.deleteActivity),
  convertProspect: a("Prospekt", "Gör om ett prospekt till kund", [ID("prospectId"), "input: { name, code }"], prospects.convertProspect),

  // ---------------------------------------------------------------- allokering
  addBlock: a(
    "Allokering",
    "Planerar in timmar per vecka",
    ["input: { userId, projectId, weeks: måndagar YYYY-MM-DD[], hoursPerWeek, note, taskId? }"],
    allocation.addBlock,
  ),
  updateBlock: a("Allokering", "Ändrar timmar i en allokering (0 = ta bort)", [ID("allocationId"), "hours"], allocation.updateBlock),
  resizeBlock: a("Allokering", "Ändrar vilka veckor en allokering gäller", [ID("allocationId"), DATE("from"), DATE("to")], allocation.resizeBlock),
  moveBlock: a("Allokering", "Flyttar en allokering till en annan vecka", [ID("allocationId"), DATE("from")], allocation.moveBlock),
  deleteBlock: a("Allokering", "Tar bort en allokering", [ID("allocationId")], allocation.deleteBlock),
  saveSprintHours: a("Allokering", "Sprinttimmar för en person en vecka", [ID("userId"), ID("projectId"), DATE("weekStart"), "hours|null"], allocation.saveSprintHours),

  // ---------------------------------------------------------------- support
  createSupportTicket: a(
    "Support",
    "Skapar ett supportärende",
    ["input: { projectId, type: bugg|fraga|andring|incident|atkomst|ovrigt, title, description, priority: low|medium|high, url? }"],
    support.createSupportTicket,
  ),
  setSupportType: a("Support", "Ändrar typ på ett supportärende", [ID("taskId"), "type"], support.setSupportType),
  setSupportWeek: a("Support", "Vem som har supporten en vecka", [DATE("weekStart (måndag)"), "userId|null"], support.setSupportWeek),
  updateSupportSettings: a(
    "Support",
    "Supportinställningar (admin)",
    ["patch: { sla_hours?: { low, medium, high }, fallback_user_id? }"],
    support.updateSupportSettings,
  ),

  // ---------------------------------------------------------------- fakturering
  createInvoices: a("Fakturering", "Skapar fakturaunderlag", ["projectIds: id[]", "month: YYYY-MM"], billing.createInvoices),
  refreshInvoice: a("Fakturering", "Räknar om ett underlag", [ID("invoiceId")], billing.refreshInvoice),
  invoiceEntriesAction: a(
    "Fakturering",
    "Flyttar tidrader: hold = vänta, nonbillable = ej debiterbar, include = ta med",
    [ID("invoiceId"), "entryIds: id[]", "action: hold|nonbillable|include"],
    billing.invoiceEntriesAction,
  ),
  setInvoiceHours: a("Fakturering", "Ändrar fakturerade timmar på en tidrad", [ID("invoiceId"), ID("timeEntryId"), "hours|null"], billing.setInvoiceHours),
  updateInvoice: a(
    "Fakturering",
    "Ändrar underlaget",
    [ID("invoiceId"), "patch: { invoice_date?, payment_terms_days?, your_reference?, order_reference?, invoice_text?, summary_text?, grouping?: project|work_type|person }"],
    billing.updateInvoice,
  ),
  addInvoiceRow: a("Fakturering", "Lägger till en egen rad", [ID("invoiceId"), "row: { description, quantity, unit, unit_price }"], billing.addInvoiceRow),
  updateInvoiceRow: a("Fakturering", "Ändrar en egen rad", [ID("invoiceId"), ID("rowId"), "row: { description, quantity, unit, unit_price }"], billing.updateInvoiceRow),
  deleteInvoiceRow: a("Fakturering", "Tar bort en egen rad", [ID("invoiceId"), ID("rowId")], billing.deleteInvoiceRow),
  ensureInvoiceSummary: a("Fakturering", "Skriver sammanfattningen till kunden", [ID("invoiceId")], billing.ensureInvoiceSummary),
  approveInvoice: a("Fakturering", "Godkänner ett underlag", [ID("invoiceId")], billing.approveInvoice),
  approveInvoices: a("Fakturering", "Godkänner flera underlag", ["invoiceIds: id[]"], billing.approveInvoices),
  reopenInvoice: a("Fakturering", "Öppnar ett godkänt underlag igen", [ID("invoiceId")], billing.reopenInvoice),
  deleteInvoice: a("Fakturering", "Tar bort ett underlag", [ID("invoiceId")], billing.deleteInvoice),
  markInvoicesSent: a("Fakturering", "Markerar fakturor som skickade", ["invoiceIds: id[]"], billing.markInvoicesSent),
  saveBillingSettings: a(
    "Fakturering",
    "Kundens faktureringsinställningar",
    [ID("projectId"), "settings: { fortnox_customer_number, your_reference, order_reference, payment_terms_days, invoice_text, grouping }", "applyTo?"],
    billing.saveBillingSettings,
  ),
  setBillingStart: a("Fakturering", "Från vilket datum tid faktureras", [DATE("date")], billing.setBillingStart),
  sendInvoicesToFortnox: a("Fakturering", "Skickar godkända fakturor till Fortnox", ["invoiceIds: id[]"], fortnox.sendInvoicesToFortnox),
  findFortnoxCustomers: a("Fakturering", "Söker kunder i Fortnox", ["query"], fortnox.findFortnoxCustomers),
  checkFortnoxCustomer: a("Fakturering", "Kollar ett kundnummer i Fortnox", ["number"], fortnox.checkFortnoxCustomer),
  saveFortnoxArticle: a("Fakturering", "Artikelnumret som används i Fortnox", ["articleNumber"], fortnox.saveFortnoxArticle),
  disconnectFortnox: a("Fakturering", "Kopplar bort Fortnox", [], fortnox.disconnectFortnox),

  // ---------------------------------------------------------------- användare och inställningar
  inviteUser: a(
    "Användare",
    "Bjuder in en användare (admin)",
    ["input: { email, fullName, company, userType?: anstalld|kund, role?: admin|medarbetare, projectId?, workRole?: designer|backend|frontend|projektledare, hiddenNav?: string[] (menyval som ska döljas, t.ex. /fakturering) }"],
    users.inviteUser,
  ),
  revokeInvite: a("Användare", "Drar tillbaka en inbjudan", [ID("userId")], users.revokeInvite),
  setUserRole: a("Användare", "Ändrar roll (admin)", [ID("userId"), "role: admin|medarbetare"], users.setUserRole),
  setUserActive: a("Användare", "Aktiverar/inaktiverar en användare (admin)", [ID("userId"), "active: boolean"], users.setUserActive),
  deleteUser: a("Användare", "Tar bort en användare (admin)", [ID("userId")], users.deleteUser),
  setAvatarUrl: a("Användare", "Profilbild (URL, null = ta bort)", [ID("userId"), "url|null"], users.setAvatarUrl),
  setMyName: a("Inställningar", "Mitt namn", ["fullName"], users.setMyName),
  setMyBirthday: a("Inställningar", "Min födelsedag", ["month|null", "day|null"], users.setMyBirthday),
  setMyWorkRole: a("Inställningar", "Min yrkesroll", ["workRole: designer|backend|frontend|projektledare"], users.setMyWorkRole),
  saveNotifyPrefs: a("Inställningar", "Vilka notiser jag vill ha", ["prefs: { assigned?, mention?, comment?, deadline?, task_updated?, time_approval?, absence_request?, absence_decided?, absence_cancelled? }"], users.saveNotifyPrefs),
  saveEmailPrefs: a("Inställningar", "Notiser via mejl", ["enabled: boolean", "types: (som saveNotifyPrefs)"], users.saveEmailPrefs),
  saveReminder: a("Inställningar", "Påminnelse om tidrapportering", ["enabled: boolean", "time: HH:MM"], settings.saveReminder),
  saveWeeklyHours: a("Inställningar", "Min arbetstid per vecka", ["hours"], settings.saveWeeklyHours),
  saveHalfDayBeforeHoliday: a("Inställningar", "Halvdag före helgdag", ["enabled: boolean"], settings.saveHalfDayBeforeHoliday),
  saveVacationMonth: a("Inställningar", "Månaden semesteråret börjar (admin)", ["month: 1–12"], settings.saveVacationMonth),
  setTimeZone: a("Inställningar", "Min tidszon, t.ex. Europe/Stockholm", ["tz"], timezone.setTimeZone),
  setLocale: a("Inställningar", "Språk (följer kontot)", ["locale: sv|en"], locale.setLocale),
  setAppearance: a("Inställningar", "Utseende (följer kontot)", ["prefs: { mode: light|dark|auto, accent: blue|green|yellow }"], locale.setAppearance),
  setHiddenNav: a("Inställningar", "Dolda menyval", [ID("userId"), "hidden: string[]"], prospects.setHiddenNav),

  // ---------------------------------------------------------------- sök
  searchEverything: a("Sök", "Söker i allt (kunder, ärenden, personer, dokument)", ["query"], search.searchEverything),
  getRecentHits: a("Sök", "Det du senast öppnat", [], search.getRecentHits),
};

const MAX = 40_000;

function ok(text: string, data?: unknown): ToolResult {
  if (data === undefined) return { text };
  let json = JSON.stringify(data, null, 1);
  if (json.length > MAX) json = `${json.slice(0, MAX)}\n… (avkortat)`;
  return { text: `${text}\n\n${json}` };
}
const fail = (text: string, data?: unknown): ToolResult => ({ ...ok(text, data), isError: true });

function isRedirect(e: unknown) {
  const digest = (e as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

// ------------------------------------------------------------------- find: id:n att skicka till run_action

const KINDS = [
  "project",
  "person",
  "task",
  "subproject",
  "sprint",
  "epic",
  "release",
  "column",
  "project_document",
  "task_document",
  "checklist",
  "comment",
  "time_entry",
  "work_type",
  "absence",
  "prospect",
  "contact",
  "note",
  "quick_task",
  "allocation",
  "invoice",
  "invoice_row",
  "notification",
  "meeting_room",
] as const;
type Kind = (typeof KINDS)[number];

const like = (s: string) => `%${s.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;

/** Första dagen i månaden efter YYYY-MM (alla månader har inte en 31:a). */
function nextMonth(month: string) {
  const [y, m] = month.split("-").map(Number);
  return m >= 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

async function find(ctx: McpContext, kind: Kind, query: string, parent: string | undefined) {
  const db = await createClient();
  const q = query.trim();
  const need = (what: string) => {
    if (!parent) throw new Error(`Ange parent (${what}-id) för ${kind}.`);
    return parent;
  };
  switch (kind) {
    case "project": {
      let r = db.from("projects").select("id, name, code, status").order("name").limit(50);
      if (q) r = r.or(`name.ilike.${like(q)},code.ilike.${like(q)}`);
      return (await r).data;
    }
    case "person": {
      let r = db.from("profiles").select("id, full_name, email, role, user_type, active").order("full_name").limit(50);
      if (q) r = r.or(`full_name.ilike.${like(q)},email.ilike.${like(q)}`);
      return (await r).data;
    }
    case "task": {
      const key = /^([A-Za-z][A-Za-z0-9]{1,9})-(\d{1,9})$/.exec(q);
      if (key) return Object.values(await tasks.resolveTaskKeys([q.toUpperCase()]));
      let r = db.from("tasks").select("id, number, title, status, project_id, assignee_id").order("updated_at", { ascending: false }).limit(30);
      if (parent) r = r.eq("project_id", parent);
      if (q) r = r.ilike("title", like(q));
      return (await r).data;
    }
    case "subproject":
      return (await db.from("subprojects").select("id, name, active").eq("project_id", need("project")).is("deleted_at", null)).data;
    case "sprint":
      return (await db.from("sprints").select("id, name, status, starts_on, ends_on").eq("project_id", need("project")).order("starts_on", { ascending: false }).limit(20)).data;
    case "epic":
      return (await db.from("epics").select("id, name, color").eq("project_id", need("project"))).data;
    case "release":
      return (await db.from("releases").select("id, name, status, release_date").eq("project_id", need("project"))).data;
    case "column":
      return tasks.getProjectColumns(need("project"));
    case "project_document":
      return (await db.from("project_documents").select("id, title, url").eq("project_id", need("project"))).data;
    case "task_document":
      return (await db.from("task_documents").select("id, title, url").eq("task_id", need("task"))).data;
    case "checklist":
      return (await db.from("task_checklist_items").select("id, text, done").eq("task_id", need("task")).order("position")).data;
    case "comment":
      return (await db.from("task_comments").select("id, body, author_id, created_at").eq("task_id", need("task")).order("created_at")).data;
    case "time_entry": {
      // query: YYYY-MM eller YYYY-MM-DD (standard: senaste 30 posterna)
      let r = db.from("time_entries").select("id, date, hours, status, project_id, task_id, description").eq("user_id", parent ?? ctx.userId).order("date", { ascending: false }).limit(100);
      if (/^\d{4}-\d{2}-\d{2}$/.test(q)) r = r.eq("date", q);
      else if (/^\d{4}-\d{2}$/.test(q)) r = r.gte("date", `${q}-01`).lt("date", nextMonth(q));
      return (await r).data;
    }
    case "work_type":
      return (await db.from("work_types").select("*")).data;
    case "absence": {
      let r = db.from("absence_requests").select("id, user_id, kind, start_date, end_date, status, note").order("start_date", { ascending: false }).limit(50);
      if (parent) r = r.eq("user_id", parent);
      return (await r).data;
    }
    case "prospect": {
      let r = db.from("prospects").select("id, name, status, value, next_step, follow_up_on").limit(100);
      if (q) r = r.ilike("name", like(q));
      return (await r).data;
    }
    case "contact":
      return (await db.from("prospect_contacts").select("*").eq("prospect_id", need("prospect"))).data;
    case "note": {
      let r = db.from("notes").select("id, body, project_id, shared, updated_at").order("updated_at", { ascending: false }).limit(30);
      if (q) r = r.ilike("body", like(q));
      return (await r).data?.map((n) => ({ ...n, body: String(n.body).slice(0, 300) }));
    }
    case "quick_task":
      return (await db.from("inbox_todos").select("id, title, done_at, estimate_hours").eq("user_id", ctx.userId)).data;
    case "allocation": {
      let r = db.from("allocations").select("id, user_id, project_id, week_start, hours, kind, note").order("week_start").limit(200);
      r = r.eq("user_id", parent ?? ctx.userId);
      if (/^\d{4}-\d{2}-\d{2}$/.test(q)) r = r.gte("week_start", q);
      return (await r).data;
    }
    case "invoice": {
      let r = db.from("invoices").select("id, project_id, period_start, period_end, status, amount").order("period_start", { ascending: false }).limit(50);
      if (parent) r = r.eq("project_id", parent);
      if (/^\d{4}-\d{2}$/.test(q)) r = r.gte("period_start", `${q}-01`).lt("period_start", nextMonth(q));
      return (await r).data;
    }
    case "invoice_row":
      return (await db.from("invoice_rows").select("*").eq("invoice_id", need("invoice"))).data;
    case "notification":
      return (await db.from("notifications").select("id, type, title, body, read_at, created_at").eq("user_id", ctx.userId).order("created_at", { ascending: false }).limit(50)).data;
    case "meeting_room":
      return meetings.listMeetingRooms();
  }
}

// ------------------------------------------------------------------- verktygen

type Tool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run: (ctx: McpContext, args: Record<string, unknown>) => Promise<ToolResult>;
};

export const APP_ACTION_TOOLS: Tool[] = [
  {
    name: "app_actions",
    description:
      "Listar ALLT du kan göra i Hilltop via run_action (kunder, ärenden, tid, veckoplan, möten, inbox, sprintar, releaser, anteckningar, frånvaro, prospekt, allokering, support, fakturering, användare, inställningar) med parametrar. Ange area för att bara se en del.",
    inputSchema: { type: "object", properties: { area: { type: "string", description: "T.ex. Kunder, Ärenden, Fakturering" } }, additionalProperties: false },
    async run(_ctx, args) {
      const area = typeof args.area === "string" ? args.area.toLowerCase() : "";
      const list = Object.entries(ACTIONS)
        .filter(([, x]) => !area || x.area.toLowerCase().includes(area))
        .map(([name, x]) => ({ action: name, area: x.area, does: x.does, args: x.params }));
      if (!list.length) return fail("Inget område matchar.", [...new Set(Object.values(ACTIONS).map((x) => x.area))]);
      return ok(
        `${list.length} funktioner. Kör med run_action { action, args: [...] } – args i den ordning som visas. Id:n hittar du med find.`,
        list,
      );
    },
  },
  {
    name: "run_action",
    description:
      "Kör en funktion i Hilltop som du (samma behörigheter som i appen). Se app_actions för namn och parametrar, och find för id:n. args är en lista i parametrarnas ordning.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string" },
        args: { type: "array", description: "Parametrarna i ordning (id:n, texter, tal, objekt)", items: {} },
      },
      required: ["action"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const name = typeof args.action === "string" ? args.action : "";
      const action = ACTIONS[name];
      if (!action) return fail(`Okänd funktion ”${name}”. Använd app_actions för att se vad som finns.`);
      const params = Array.isArray(args.args) ? args.args : args.args === undefined ? [] : [args.args];
      try {
        const blocked = await customerActionError(ctx, name, params);
        if (blocked) return fail(blocked);
        const res = await asUser(ctx, () => action.fn(...params));
        const err = res && typeof res === "object" && "error" in res ? (res as { error?: unknown }).error : undefined;
        if (typeof err === "string" && err) return fail(err);
        return ok(`${action.does}: klart.`, res ?? undefined);
      } catch (e) {
        if (isRedirect(e)) return ok(`${action.does}: klart.`);
        return fail(`Det gick inte: ${e instanceof Error ? e.message : "okänt fel"}`);
      }
    },
  },
  {
    name: "find",
    description:
      "Hittar id:n att använda med run_action. kind: project, person, task, subproject/sprint/epic/release/column/project_document (parent = kundens id), task_document/checklist/comment (parent = ärendets id), time_entry (query YYYY-MM eller datum; parent = person), work_type, absence (parent = person), prospect, contact (parent = prospekt), note, quick_task, allocation (query = från vecka; parent = person), invoice (query YYYY-MM; parent = kund), invoice_row (parent = faktura), notification, meeting_room.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: [...KINDS] },
        query: { type: "string", description: "Sökord, nyckel (HIL-12), månad eller datum" },
        parent: { type: "string", description: "Id på kund, ärende, prospekt, faktura eller person" },
      },
      required: ["kind"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const kind = args.kind as Kind;
      if (!KINDS.includes(kind)) return fail("Okänd kind.");
      try {
        const rows = await asUser(ctx, () => find(ctx, kind, typeof args.query === "string" ? args.query : "", typeof args.parent === "string" ? args.parent : undefined));
        const list = Array.isArray(rows) ? rows : [];
        return ok(list.length ? `${list.length} träffar.` : "Inga träffar.", list);
      } catch (e) {
        return fail(e instanceof Error ? e.message : "Sökningen misslyckades.");
      }
    },
  },
];
