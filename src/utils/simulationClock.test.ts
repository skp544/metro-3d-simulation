import assert from "node:assert/strict";
import { test } from "node:test";
import { frameSimSeconds, simSeconds } from "./simulationClock.ts";

test("frame clock: a slow callback cannot move the train ahead of its follow camera", () => {
  const state = { playing: true, speed: 8, clock: { simAtBase: 100, realAtBase: 1000 } };
  const frame = { elapsedTime: 1 };
  const camera = frameSimSeconds(state, frame, 2000);
  const train = frameSimSeconds(state, frame, 2250);
  assert.equal(camera, 108); assert.equal(train, camera);
  assert.equal(simSeconds(state, 2250) - camera, 2, "separate sampling previously differed by two simulated seconds");
  frame.elapsedTime += .016;
  assert.equal(frameSimSeconds(state, frame, 2266), 110.128);
});
test("frame clock: renderer roots are independent, pause and speed rebases remain continuous", () => {
  const a = { elapsedTime: 1 }, b = { elapsedTime: 1 };
  const state = { playing: true, speed: 1, clock: { simAtBase: 100, realAtBase: 1000 } };
  assert.equal(frameSimSeconds(state, a, 2000), 101);
  assert.equal(frameSimSeconds(state, b, 3000), 102);
  const paused = { ...state, playing: false, clock: { simAtBase: 102, realAtBase: 3000 } };
  a.elapsedTime = 2;
  assert.equal(frameSimSeconds(paused, a, 4000), 102);
  a.elapsedTime = 3;
  assert.equal(frameSimSeconds({ ...paused, playing: true, speed: 4, clock: { simAtBase: 102, realAtBase: 4000 } }, a, 4500), 104);
});
