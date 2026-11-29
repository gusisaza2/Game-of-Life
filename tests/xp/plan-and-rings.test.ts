import assert from "node:assert/strict";
import { test } from "node:test";
import { weekDays } from "../../src/lib/xp/dates.ts";
import { areaRings, dailyRing, isHabitPlannedOn, isTaskPlannedOn } from "../../src/lib/xp/rings.ts";
import type { RingItem } from "../../src/lib/xp/rings.ts";
import {
  applyNewChosenDays,
  daysStillNeeded,
  defaultWeekPlan,
  moveSession,
  placeSession,
  replacePlannedDay,
} from "../../src/lib/xp/weekly-plan.ts";

const [MON, TUE, WED, THU, FRI, SAT, SUN] = weekDays("2026-11-30");
const OLD = "2026-01-01";

// --- Area rings (decisions 5 to 5c) ---

const item = (areaId: string, projectedXp: number, extra: Partial<RingItem> = {}): RingItem => ({
  areaId,
  planned: true,
  projectedXp,
  earnedXp: null,
  ...extra,
});

const areas = ["physical", "career", "mental", "relationships", "exploration"];

test("Gus's example: only the two habits done", () => {
  const rings = areaRings(areas, [
    item("physical", 60),
    item("physical", 25, { earnedXp: 25 }),
    item("career", 60),
    item("mental", 25, { earnedXp: 25 }),
    item("relationships", 12),
  ]);
  assert.equal(Math.round(rings.physical.fill! * 100), 29);
  assert.equal(rings.mental.fill, 1);
  assert.equal(rings.career.fill, 0);
  assert.equal(rings.relationships.fill, 0);
  assert.equal(rings.exploration.fill, null); // no plan
});

test("unplanned work shows as extra and does not fill the ring", () => {
  const rings = areaRings(areas, [
    item("physical", 60),
    item("physical", 25, { earnedXp: 25 }),
    item("physical", 75, { planned: false, earnedXp: 75 }),
    item("exploration", 10, { planned: false, earnedXp: 10 }),
  ]);
  assert.equal(rings.physical.achieved, 25);
  assert.equal(rings.physical.extra, 75);
  assert.equal(rings.exploration.fill, null);
  assert.equal(rings.exploration.extra, 10);
});

test("the plan is live: adding to today lowers the ring, moving it out raises it", () => {
  const habit = item("physical", 25, { earnedXp: 25 });
  assert.equal(areaRings(areas, [habit]).physical.fill, 1);
  const added = areaRings(areas, [habit, item("physical", 50)]).physical;
  assert.equal(added.expected, 75);
  assert.equal(Math.round(added.fill! * 100), 33);
  assert.equal(areaRings(areas, [habit]).physical.fill, 1);
});

test("planned today: due today or blocked today; overdue alone does not count", () => {
  assert.equal(isTaskPlannedOn({ dueDate: MON, blockDays: [] }, MON), true);
  assert.equal(isTaskPlannedOn({ dueDate: FRI, blockDays: [MON] }, MON), true);
  assert.equal(isTaskPlannedOn({ dueDate: "2026-11-20", blockDays: [] }, MON), false);
});

test("habits planned today", () => {
  const weekly = { mode: "times_per_week", times: 3 } as const;
  assert.equal(isHabitPlannedOn(weekly, MON, "normal", [MON, WED]), true);
  assert.equal(isHabitPlannedOn(weekly, TUE, "normal", [MON, WED]), false);
  assert.equal(isHabitPlannedOn({ mode: "fixed_days", days: ["monday"] }, MON, "normal"), true);
  assert.equal(isHabitPlannedOn({ mode: "fixed_days", days: ["monday"] }, MON, "port"), false);
});

test("daily ring: full at the expected day, overloaded above 150%", () => {
  assert.deepEqual(dailyRing(75, 5), { expected: 150, fill: 0.5, complete: false, overloaded: false });
  assert.equal(dailyRing(150, 5).complete, true);
  assert.equal(dailyRing(225, 5).overloaded, false);
  assert.equal(dailyRing(226, 5).overloaded, true);
});

// --- Chosen days (decisions 5d to 5d-3) ---

const MWF = ["monday", "wednesday", "friday"] as const;

test("chosen days repeat each week, from the creation day on", () => {
  assert.deepEqual(defaultWeekPlan(MON, MWF, OLD), [MON, WED, FRI]);
  assert.deepEqual(defaultWeekPlan(MON, MWF, WED), [WED, FRI]);
});

test("a short creation week asks for the missing days", () => {
  // Created Thursday: goal 1, Friday already chosen. Saturday: nothing needed.
  assert.equal(daysStillNeeded({ plan: [FRI], completed: [] }, 1, THU), 0);
  assert.equal(daysStillNeeded({ plan: [], completed: [] }, 2, WED), 2);
});

test("moving Monday to Tuesday", () => {
  const moved = moveSession({ plan: [MON, WED, FRI], completed: [] }, { from: MON, to: TUE, today: MON });
  assert.deepEqual(moved, { ok: true, plan: [TUE, WED, FRI] });
});

test("a move stays in the week, ahead of today, on a free day", () => {
  const week = { plan: [MON, WED, FRI], completed: [MON] };
  const move = (from: string, to: string, today = TUE) => {
    const result = moveSession(week, { from, to, today });
    return result.ok ? "ok" : result.reason;
  };
  assert.equal(move(MON, THU), "already_done");
  assert.equal(move(TUE, THU), "not_planned");
  assert.equal(move(WED, "2026-12-08"), "other_week");
  assert.equal(move(WED, MON), "past");
  assert.equal(move(WED, FRI), "taken");
  assert.equal(move(WED, SUN), "ok");
});

test("a session on another day replaces the missed one without asking", () => {
  const placed = placeSession({ plan: [MON, WED, FRI], completed: [] }, 3, TUE);
  assert.deepEqual(placed, { kind: "replaces_missed", released: MON, plan: [TUE, WED, FRI] });
});

test("with nothing missed, it asks which pending day to give up", () => {
  const placed = placeSession({ plan: [MON, WED, FRI], completed: [MON] }, 3, TUE);
  assert.deepEqual(placed, { kind: "ask_which", options: [WED, FRI] });
  assert.deepEqual(replacePlannedDay([MON, WED, FRI], WED, TUE), [MON, TUE, FRI]);
});

test("chosen day, extra session, and nothing to give up", () => {
  assert.deepEqual(placeSession({ plan: [MON, WED, FRI], completed: [] }, 3, MON), { kind: "planned" });
  assert.deepEqual(placeSession({ plan: [MON, WED, FRI], completed: [MON, WED, FRI] }, 3, SAT), {
    kind: "extra",
  });
  assert.deepEqual(placeSession({ plan: [FRI], completed: [] }, 2, THU), {
    kind: "added",
    plan: [THU, FRI],
  });
});

test("new chosen days apply at once and keep what was done", () => {
  const plan = applyNewChosenDays(MON, ["tuesday", "thursday", "saturday"], {
    createdDay: OLD,
    today: WED,
    completed: [MON],
  });
  assert.deepEqual(plan, [MON, THU, SAT]);
  assert.equal(daysStillNeeded({ plan, completed: [MON] }, 3, WED), 0);
  const late = applyNewChosenDays(MON, ["tuesday", "thursday", "saturday"], {
    createdDay: OLD,
    today: FRI,
    completed: [MON],
  });
  assert.equal(daysStillNeeded({ plan: late, completed: [MON] }, 3, FRI), 1);
});
