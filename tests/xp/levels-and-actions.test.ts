import assert from "node:assert/strict";
import { test } from "node:test";
import { actionXp, isPlanned } from "../../src/lib/xp/action-xp.ts";
import {
  LEVEL_THRESHOLDS,
  computedLevel,
  currentExpectedDayXp,
  levelProgress,
  migrationXp,
  nextPlayerLevel,
  stageOf,
  xpForLevel,
} from "../../src/lib/xp/levels.ts";

// Spec section 13.

test("XP(1..16) matches the spec table", () => {
  assert.deepEqual(
    Array.from({ length: 16 }, (_, i) => xpForLevel(i + 1)),
    [50, 125, 225, 325, 475, 625, 800, 1000, 1225, 1475, 1725, 2025, 2325, 2650, 3000, 3350],
  );
});

test("T(1..16) matches the spec table", () => {
  assert.deepEqual(
    LEVEL_THRESHOLDS.slice(1),
    [50, 175, 400, 725, 1200, 1825, 2625, 3625, 4850, 6325, 8050, 10075, 12400, 15050, 18050, 21400],
  );
});

test("computed level", () => {
  for (const [xp, level] of [
    [0, 0],
    [49, 0],
    [50, 1],
    [1484, 5],
    [21400, 16],
    [99999, 16],
  ]) {
    assert.equal(computedLevel(xp), level, `${xp} XP`);
  }
});

test("expected day for the current level", () => {
  assert.equal(currentExpectedDayXp(0), 75);
  assert.equal(currentExpectedDayXp(5), 150);
  assert.equal(currentExpectedDayXp(15), 300);
  assert.equal(currentExpectedDayXp(16), 300);
});

test("the stored level never goes down", () => {
  assert.equal(nextPlayerLevel(5, 1000), 5);
  assert.equal(nextPlayerLevel(5, 1825), 6);
});

test("level bar: climbing, recovering after an undo, and maximum", () => {
  assert.deepEqual(levelProgress(5, 1484), {
    kind: "climbing",
    level: 5,
    earned: 284,
    needed: 625,
    remaining: 341,
    fill: 284 / 625,
  });
  assert.deepEqual(levelProgress(5, 1175), { kind: "recovering", level: 5, remaining: 25, fill: 0 });
  assert.deepEqual(levelProgress(16, 30000), { kind: "max", level: 16, fill: 1 });
});

test("stages are labels over levels", () => {
  assert.deepEqual(
    [0, 3, 4, 6, 7, 9, 10, 12, 13, 16].map(stageOf),
    [
      "Stability",
      "Stability",
      "Momentum",
      "Momentum",
      "Growth",
      "Growth",
      "Balance",
      "Balance",
      "Healthy Life",
      "Healthy Life",
    ],
  );
});

test("migration: 148.36 v1 XP becomes 1484 XP, level 5", () => {
  assert.equal(migrationXp(148.36), 1484);
  assert.equal(computedLevel(migrationXp(148.36)), 5);
});

const today = "2026-12-01";
const yesterday = "2026-11-30";

test("action XP", () => {
  const hardToday = isPlanned({ createdDay: today }, today);
  const hardYesterday = isPlanned({ createdDay: yesterday }, today);
  assert.equal(actionXp({ type: "mission", difficulty: "hard", planned: hardToday }), 75);
  assert.equal(actionXp({ type: "mission", difficulty: "hard", planned: hardYesterday }), 90);
  assert.equal(actionXp({ type: "mission", difficulty: "easy", planned: true }), 30);
  assert.equal(actionXp({ type: "mission", difficulty: "normal", planned: false }), 50);
  assert.equal(actionXp({ type: "mission", difficulty: "normal", planned: true }), 60);
  assert.equal(actionXp({ type: "chore", planned: true }), 12);
  assert.equal(actionXp({ type: "chore", planned: false }), 10);
  assert.equal(actionXp({ type: "habit" }), 25);
  assert.equal(actionXp({ type: "event" }), 25);
});

test("a task reactivated today is not planned", () => {
  assert.equal(isPlanned({ createdDay: "2026-11-01", reactivatedDay: today }, today), false);
  assert.equal(isPlanned({ createdDay: "2026-11-01", reactivatedDay: yesterday }, today), true);
});
