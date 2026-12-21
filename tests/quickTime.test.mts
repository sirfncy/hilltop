import { test } from "node:test";
import assert from "node:assert/strict";
import { parseQuickTime, quickHours, quickTimeComplete } from "../src/lib/quickTime.ts";

const projects = [
  { id: "p1", name: "Happy Mountain House", code: "HMH", subprojects: [], tasks: [{ id: "t1", key: "HMH-12", title: "Filmer" }] },
  { id: "p2", name: "Odd Hill", code: "OH", subprojects: [{ id: "s1", name: "Webb" }, { id: "s2", name: "Support" }], tasks: [] },
  { id: "p3", name: "Internt", code: "INT", subprojects: [{ id: "s3", name: "Allmänt" }], tasks: [] },
];
const workTypes = [
  { id: "w1", key: "design", name: "Design" },
  { id: "w2", key: "dev", name: "Utveckling" },
  { id: "w3", key: "pm", name: "Projektledning" },
];
const parse = (s: string) => parseQuickTime(s, projects, workTypes);

test("tid, kund, arbetstyp och kommentar", () => {
  assert.deepEqual(parse("1,5h hmh design kontroll av filmer"), {
    hours: 1.5, projectId: "p1", subprojectId: null, taskId: null, workTypeId: "w1", comment: "kontroll av filmer",
  });
});

test("tiden kan stå sist och skrivas på flera sätt", () => {
  assert.equal(parse("hmh möte 1:30").hours, 1.5);
  assert.equal(parse("hmh möte 45m").hours, 0.75);
  assert.equal(parse("2 h hmh möte").hours, 2);
  assert.equal(parse("hmh möte 2 tim").hours, 2);
  assert.equal(quickHours("1e2"), null);
});

test("kund på namn i flera ord, och delprojekt", () => {
  const q = parse("2h odd hill support utv felsökning");
  assert.equal(q.projectId, "p2");
  assert.equal(q.subprojectId, "s2");
  assert.equal(q.workTypeId, "w2");
  assert.equal(q.comment, "felsökning");
});

test("ärendenyckel ger kund och ärende", () => {
  const q = parse("1h hmh-12");
  assert.equal(q.projectId, "p1");
  assert.equal(q.taskId, "t1");
  assert.equal(quickTimeComplete(q, projects), true);
  // Text efter nyckeln blir inte kommentar: ärendet säger vad tiden gäller
  assert.deepEqual([parse("1h hmh-12 fixade filmerna").taskId, parse("1h hmh-12 fixade filmerna").comment], ["t1", ""]);
});

test("ensamt delprojekt väljs, flera kräver val", () => {
  assert.equal(parse("1h int möte").subprojectId, "s3");
  const q = parse("1h oh möte");
  assert.equal(q.subprojectId, null);
  assert.equal(quickTimeComplete(q, projects), false);
});

test("ord i kommentaren tolkas inte som kund", () => {
  const q = parse("1h hmh pratade med odd hill");
  assert.equal(q.projectId, "p1");
  assert.equal(q.comment, "pratade med odd hill");
});

test("ett tal sist i kommentaren blir inte tid", () => {
  const q = parse("hmh fixade bugg 42");
  assert.equal(q.hours, null);
  assert.equal(q.comment, "fixade bugg 42");
  assert.equal(parse("hmh möte 1,5").hours, 1.5);
  assert.equal(quickTimeComplete(parse("30h hmh möte"), projects), false);
});

test("arbetstyp går före kundens initialer", () => {
  const withPm = [...projects, { id: "p9", name: "Projekt Måne", code: "MOON", subprojects: [], tasks: [] }];
  const q = parseQuickTime("1h hmh pm avstämning", withPm, workTypes);
  assert.equal(q.projectId, "p1");
  assert.equal(q.workTypeId, "w3");
  assert.equal(parseQuickTime("1h pm hmh avstämning", withPm, workTypes).projectId, "p1");
});

test("saknas något är raden inte klar", () => {
  assert.equal(quickTimeComplete(parse("hmh design skisser"), projects), false);
  assert.equal(quickTimeComplete(parse("1h skisser"), projects), false);
  assert.equal(quickTimeComplete(parse("1,1h hmh skisser"), projects), false);
  assert.equal(quickTimeComplete(parse("1h hmh"), projects), false);
});

test("resten av raden som stämmer med ett ärendes titel länkar ärendet", () => {
  const hund = [
    {
      id: "h", name: "Hund Med Henrik", code: "HUN", subprojects: [],
      tasks: [
        { id: "a", key: "HUN-1", title: "Prova göra ankarlänkar i en PDF" },
        { id: "b", key: "HUN-2", title: "Ny startsida" },
        { id: "c", key: "HUN-3", title: "Prova gammal design", done: true },
      ],
    },
  ];
  const p = (s: string) => parseQuickTime(s, hund, workTypes);
  assert.deepEqual([p("1h hund prova").taskId, p("1h hund prova").comment], ["a", ""]);
  assert.equal(p("1h hund ankar pdf").taskId, "a");
  // Ord som inte finns i titeln: vanlig kommentar
  assert.deepEqual([p("1h hund prova nya typsnitt").taskId, p("1h hund prova nya typsnitt").comment], [null, "prova nya typsnitt"]);
  // Stämmer flera ärenden väljs inget
  assert.equal(parseQuickTime("1h hund prova", [{ ...hund[0], tasks: hund[0].tasks.map((t) => ({ ...t, done: false })) }], workTypes).taskId, null);
  // För kort för att gissa på
  assert.equal(p("1h hund ny").taskId, null);
});

test("fler sätt att skriva tid", () => {
  assert.deepEqual([parse("30 minuter hmh möte").hours, parse("30 minuter hmh möte").projectId], [0.5, "p1"]);
  assert.deepEqual([parse("1h 30m hmh möte").hours, parse("1h 30m hmh möte").comment], [1.5, "möte"]);
  assert.deepEqual([parse("1 h 30 min hmh möte").hours, parse("1 h 30 min hmh möte").projectId], [1.5, "p1"]);
  assert.deepEqual([parse("2 hours hmh meeting").hours, parse("2 hours hmh meeting").projectId], [2, "p1"]);
  assert.equal(parse("1,5 timmar hmh möte").hours, 1.5);
});

test("slutet av kommentaren äts inte upp som tid", () => {
  assert.deepEqual([parse("hmh uppdaterade till version 2.0").hours, parse("hmh uppdaterade till version 2.0").comment], [null, "uppdaterade till version 2.0"]);
  assert.deepEqual([parse("hmh möte kl 13:30").hours, parse("hmh möte kl 13:30").comment], [null, "möte kl 13:30"]);
  assert.deepEqual([parse("hmh bytte 5 m").hours, parse("hmh bytte 5 m").comment], [null, "bytte 5 m"]);
  // Tiden först gäller, även om kommentaren slutar på ett tal med enhet
  assert.deepEqual([parse("1h hmh höjde gränsen till 2h").hours, parse("1h hmh höjde gränsen till 2h").comment], [1, "höjde gränsen till 2h"]);
});

test("vald kund och vald tid styr tolkningen", () => {
  // Kunden är vald för hand: ett ärende hos en annan kund följer inte med, och kunden i texten byter inte kund
  const other = parseQuickTime("1h hmh-12", projects, workTypes, { projectId: "p2" });
  assert.deepEqual([other.projectId, other.taskId], ["p2", null]);
  assert.deepEqual(parseQuickTime("1h hmh support", projects, workTypes, { projectId: "p2" }).subprojectId, "s2");
  // Kunden gäller redan: ärendet känns igen på titeln utan att kunden skrivs
  assert.equal(parseQuickTime("1h filmer", projects, workTypes, { projectId: "p1" }).taskId, "t1");
  // Tiden är vald för hand: tal i texten hör till kommentaren
  const pinned = parseQuickTime("hmh möte 2h", projects, workTypes, { skipHours: true });
  assert.deepEqual([pinned.hours, pinned.comment], [null, "möte 2h"]);
});
