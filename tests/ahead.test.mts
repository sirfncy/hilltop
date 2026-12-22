import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { fetchAhead } from "../src/lib/ahead.ts";
import { trackSave } from "../src/lib/saves.ts";

/** Räknar hämtningarna. Den första svarar "a 1", nästa "a 2". */
function rows(t: TestContext, fail = false) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const asked: string[] = [];
  const ahead = fetchAhead(async (id) => {
    asked.push(id);
    if (fail && asked.length === 1) throw new Error("avbrott");
    return `${id} ${asked.length}`;
  });
  return { ahead, asked, wait: (ms: number) => t.mock.timers.tick(ms) };
}

test("hämtar när pekaren har stannat, och svaret används en gång", async (t) => {
  const { ahead, asked, wait } = rows(t);
  ahead.hover("a").onPointerEnter();
  wait(100);
  assert.deepEqual(asked, ["a"]);
  assert.equal(await ahead.take("a"), "a 1");
  assert.equal(ahead.take("a"), undefined);
});

test("hämtar inte rader man bara far förbi, eller samma rad två gånger", (t) => {
  const { ahead, asked, wait } = rows(t);
  ahead.hover("a").onPointerEnter();
  wait(30);
  ahead.hover("a").onPointerLeave();
  ahead.hover("b").onPointerEnter();
  wait(100);
  ahead.hover("b").onPointerEnter();
  wait(100);
  assert.deepEqual(asked, ["b"]);
  assert.equal(ahead.take("a"), undefined);
});

test("hämtar när man går till raden med tangentbordet, men inte när en stängd panel lämnar tillbaka fokus", (t) => {
  const { ahead, asked, wait } = rows(t);
  ahead.hover("a").onFocus({ relatedTarget: null });
  wait(100);
  assert.deepEqual(asked, []);
  ahead.hover("b").onFocus({ relatedTarget: new EventTarget() });
  wait(100);
  assert.deepEqual(asked, ["b"]);
});

test("ett svar från före en sparning, eller som hunnit bli gammalt, används inte", (t) => {
  const { ahead, wait } = rows(t);
  ahead.hover("a").onPointerEnter();
  wait(100);
  trackSave(Promise.resolve());
  assert.equal(ahead.take("a"), undefined);
  ahead.hover("a").onPointerEnter();
  wait(100);
  wait(10_000);
  assert.equal(ahead.take("a"), undefined);
});

test("gick det inte att hämta i förväg hämtas det på nytt när raden öppnas", async (t) => {
  const { ahead, wait } = rows(t, true);
  ahead.hover("a").onPointerEnter();
  wait(100);
  assert.equal(await ahead.take("a"), "a 2");
});
