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
