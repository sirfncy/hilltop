import { test } from "node:test";
import assert from "node:assert/strict";
import { savesDone, savesUnderway, trackSave } from "../src/lib/saves.ts";

/** En sparning som blir klar när man säger till */
function save() {
  let finish = () => {};
  let fail = () => {};
  const promise = new Promise<void>((resolve, reject) => {
    finish = resolve;
    fail = () => reject(new Error("avbrott"));
  });
  trackSave(promise);
  return { finish, fail };
}

const isDone = async (wait: Promise<void>) => {
  let done = false;
  void wait.then(() => (done = true));
  await new Promise((r) => setTimeout(r, 5));
  return done;
};

test("läsningen går direkt när inget sparas", async () => {
  assert.equal(await isDone(savesDone()), true);
});

test("läsningen väntar tills allt som var på väg har sparats", async () => {
  const [first, second] = [save(), save()];
  const wait = savesDone();
  first.finish();
  assert.equal(await isDone(wait), false);
  second.finish();
  assert.equal(await isDone(wait), true);
  assert.equal(savesUnderway(), false);
});

test("en sparning som startar i samma ögonblick räknas med", async () => {
  const wait = savesDone();
  const late = save();
  assert.equal(await isDone(wait), false);
  late.finish();
  assert.equal(await isDone(wait), true);
});

test("en sparning som misslyckas håller inte upp läsningen", async () => {
  const broken = save();
  const wait = savesDone();
  broken.fail();
  assert.equal(await isDone(wait), true);
  assert.equal(savesUnderway(), false);
});

test("läsningen väntar aldrig längre än maxtiden", async () => {
  const slow = save();
  assert.equal(await isDone(savesDone(1)), true);
  slow.finish();
});
