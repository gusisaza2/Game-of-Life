import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, nextMonday, valueOn, weekStart, weekdayOf } from "../../src/lib/xp/dates.ts";
import { completeHabit } from "../../src/lib/xp/habit-streak.ts";
import {
  actionXpOnDay,
  closingBonus,
  totalXp,
  undoEntry,
  withoutClosingBonus,
  xpOnDay,
} from "../../src/lib/xp/ledger.ts";
import type { XpLedgerEntry, XpSource } from "../../src/lib/xp/ledger.ts";
import {
  completeMission,
  evaluateMissionStreak,
  replayMissionDay,
} from "../../src/lib/xp/mission-streak.ts";
import {
  isValidPortDays,
  portDaysEffectiveFrom,
  shouldSuggestLighterLoad,
  stormShifts,
} from "../../src/lib/xp/rest-days.ts";
import { newStreak } from "../../src/lib/xp/streak.ts";

const MONDAY = "2026-11-30";
const TUESDAY = "2026-12-01";
const noRest = { portDays: [], stormDays: new Set<string>() };

let ids = 0;
const entry = (
  source: XpSource,
  amount: number,
  extra: Partial<XpLedgerEntry> = {},
): XpLedgerEntry => ({
  id: `e${++ids}`,
  player_id: "p",
  source,
  amount,
  day: MONDAY,
  created_at: `${MONDAY}T12:00:00Z`,
  ...extra,
});

// --- Spec section 13: mission streak ---

test("two Normal missions the same day: counter +1 once, 100 XP pending", () => {
  const first = completeMission(newStreak(), { xp: 50, kind: "normal", dayAlreadyCounted: false });
  const second = completeMission(first.state, { xp: 50, kind: "normal", dayAlreadyCounted: true });
  assert.equal(second.state.count, 1);
  assert.equal(second.state.xpSinceLastPaid, 100);
});

test("a day with no missions and no active goals is skipped", () => {
  const state = { ...newStreak(), count: 4 };
  const after = evaluateMissionStreak(
    state,
    { missionDays: new Set(), calendar: noRest, hasActiveGoalsOn: () => false },
    MONDAY,
    addDays(MONDAY, 5),
  );
  assert.deepEqual(after, state);
});

test("days without a mission do count as misses while a goal is active", () => {
  const after = evaluateMissionStreak(
    { ...newStreak(), count: 12 },
    { missionDays: new Set(), calendar: noRest, hasActiveGoalsOn: () => true },
    MONDAY,
    addDays(MONDAY, 2),
  );
  assert.equal(after.count, 10);
});

test("three days with one Normal mission each: +45 on the third", () => {
  let state = newStreak();
  const bonuses = [];
  for (let i = 0; i < 3; i++) {
    const step = completeMission(state, { xp: 50, kind: "normal", dayAlreadyCounted: false });
    state = step.state;
    if (step.bonus) bonuses.push(step.bonus);
  }
  assert.deepEqual(bonuses, [{ milestone: 3, amount: 45 }]);
});

test("missions on storm days feed the bonus, on port days they do not", () => {
  const state = { ...newStreak(), count: 2 };
  const storm = completeMission(state, { xp: 90, kind: "storm", dayAlreadyCounted: false });
  assert.deepEqual(storm.state, { ...state, xpSinceLastPaid: 90 });
  const port = completeMission(state, { xp: 90, kind: "port", dayAlreadyCounted: false });
  assert.deepEqual(port.state, state);
});

test("undoing the day's first mission hands the day and its bonus to the next", () => {
  const before = { ...newStreak(), count: 2, xpSinceLastPaid: 100 };
  const both = replayMissionDay(before, [
    { id: "a", xp: 50, kind: "normal" as const },
    { id: "b", xp: 75, kind: "normal" as const },
  ]);
  assert.deepEqual(both.bonuses.map((b) => [b.completion.id, b.bonus.amount]), [["a", 45]]);
  const withoutA = replayMissionDay(before, [{ id: "b", xp: 75, kind: "normal" as const }]);
  assert.equal(withoutA.state.count, 3);
  assert.deepEqual(withoutA.bonuses.map((b) => [b.completion.id, b.bonus.amount]), [["b", 55]]);
  assert.deepEqual(replayMissionDay(before, []).state, before);
});

test("7: missions done before a storm was marked keep counting", () => {
  const day = replayMissionDay(newStreak(), [
    { xp: 50, kind: "normal" as const },
    { xp: 50, kind: "storm" as const },
  ]);
  assert.equal(day.state.count, 1);
  assert.equal(day.state.xpSinceLastPaid, 100);
});

// --- Spec section 13: closings ---

test("closing bonuses", () => {
  assert.equal(closingBonus("hito", 8 * 50), 40);
  assert.equal(closingBonus("goal", 20 * 50), 150);
  assert.equal(closingBonus("goal", 20 * 50, "abandoned"), 0);
  assert.equal(closingBonus("hito", 0), 0);
});

test("reopening a goal removes its +150", () => {
  const entries = [
    entry("mission", 50, { goal_id: "g" }),
    entry("goal_close", 150, { goal_id: "g" }),
    entry("goal_close", 60, { goal_id: "other" }),
  ];
  assert.deepEqual(
    withoutClosingBonus(entries, { kind: "goal", id: "g" }).map((e) => e.amount),
    [50, 60],
  );
});

// --- Spec section 13: storm ---

test("a mission due today moves to tomorrow when the day becomes a storm", () => {
  const plan = stormShifts(
    [
      { id: "today", type: "mission", dueDate: MONDAY, completed: false },
      { id: "overdue", type: "mission", dueDate: "2026-11-20", completed: false },
      { id: "done", type: "chore", dueDate: MONDAY, completed: true },
      { id: "undated", type: "chore", dueDate: null, completed: false },
    ],
    MONDAY,
  );
  assert.deepEqual(plan, { shifts: [{ id: "today", from: MONDAY, to: TUESDAY }], atCap: [] });
});

test("14: only today and the six days after move", () => {
  const due = (id: string, dueDate: string) => ({ id, type: "chore" as const, dueDate, completed: false });
  const plan = stormShifts(
    [due("sunday", "2026-12-06"), due("nextWeek", "2026-12-07"), due("january", "2027-01-15")],
    MONDAY,
  );
  assert.deepEqual(plan.shifts, [{ id: "sunday", from: "2026-12-06", to: "2026-12-07" }]);
});

test("15: a preparation that would reach its event's day waits for the player", () => {
  const prep = (id: string, dueDate: string, eventDay: string) => ({
    id,
    type: "mission" as const,
    dueDate,
    completed: false,
    eventDay,
  });
  const plan = stormShifts(
    [
      prep("room", MONDAY, "2026-12-02"),
      prep("dayBefore", TUESDAY, "2026-12-02"),
      prep("eventToday", MONDAY, MONDAY),
      prep("pastEvent", MONDAY, "2026-11-20"),
    ],
    MONDAY,
  );
  assert.deepEqual(plan.shifts.map((s) => s.id), ["room", "pastEvent"]);
  assert.deepEqual(plan.atCap.map((s) => s.id), ["dayBefore", "eventToday"]);
});

test("18: the first port days count from today, later changes from Monday", () => {
  const wednesday = "2026-12-02";
  assert.equal(portDaysEffectiveFrom([], wednesday), wednesday);
  const chosen = [{ effectiveFrom: wednesday, value: ["thursday" as const] }];
  assert.equal(portDaysEffectiveFrom(chosen, wednesday), "2026-12-07");
  assert.equal(portDaysEffectiveFrom(chosen, "2026-12-07"), "2026-12-14");
});

test("XP earned before marking a storm stays in the ledger", () => {
  const entries = [entry("mission", 60)];
  stormShifts([], MONDAY); // a storm only moves dates
  assert.equal(xpOnDay(entries, MONDAY), 60);
});

test("four storms in fourteen days raise the gentle suggestion", () => {
  const days = (offsets: number[]) => new Set(offsets.map((n) => addDays(MONDAY, -n)));
  assert.equal(shouldSuggestLighterLoad(days([0, 2, 5]), MONDAY), false);
  assert.equal(shouldSuggestLighterLoad(days([0, 2, 5, 13]), MONDAY), true);
  assert.equal(shouldSuggestLighterLoad(days([0, 2, 5, 14]), MONDAY), false);
});

test("one or two different port days", () => {
  assert.equal(isValidPortDays(["sunday"]), true);
  assert.equal(isValidPortDays(["monday", "tuesday"]), true);
  assert.equal(isValidPortDays([]), false);
  assert.equal(isValidPortDays(["monday", "monday"]), false);
  assert.equal(isValidPortDays(["monday", "tuesday", "friday"]), false);
});

// --- Spec section 13: undo ---

test("undoing the completion that reached milestone 3 removes both entries", () => {
  const before = { ...newStreak(), count: 2, xpSinceLastPaid: 50 };
  const step = completeHabit(before, {
    frequency: { mode: "times_per_week", times: 7 },
    createdDay: "2026-01-01",
    day: MONDAY,
    xp: 25,
    kind: "normal",
    completedDaysBefore: [],
  });
  assert.equal(step.state.count, 3);
  assert.deepEqual(step.bonus, { milestone: 3, amount: 25 });

  const action = entry("habit", 25);
  const bonus = entry("habit_streak", 25, { parent_entry_id: action.id });
  const older = entry("chore", 10);
  const undone = undoEntry([older, action, bonus], action.id, MONDAY);
  assert.ok(undone.ok);
  assert.deepEqual(undone.entries, [older]);
  assert.deepEqual(undone.removed, [action, bonus]);
  assert.equal(before.count, 2); // the saved state is what gets restored
});

test("yesterday's completion cannot be undone", () => {
  const action = entry("mission", 50);
  assert.deepEqual(undoEntry([action], action.id, TUESDAY), { ok: false, reason: "not_today" });
});

test("the day's ring ignores streak and closing bonuses", () => {
  const entries = [
    entry("mission", 60),
    entry("habit", 25),
    entry("habit_streak", 25),
    entry("goal_close", 150),
    entry("mission", 50, { day: TUESDAY }),
  ];
  assert.equal(actionXpOnDay(entries, MONDAY), 85);
  assert.equal(xpOnDay(entries, MONDAY), 260);
  assert.equal(totalXp(entries), 310);
});

// --- Dates ---

test("calendar days and weeks", () => {
  assert.equal(weekdayOf(MONDAY), "monday");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(weekStart("2026-12-06"), MONDAY);
  assert.equal(nextMonday(MONDAY), "2026-12-07");
});

test("a changed setting applies from its Monday on", () => {
  const history = [
    { effectiveFrom: "2026-01-01", value: ["sunday"] },
    { effectiveFrom: nextMonday(TUESDAY), value: ["monday"] },
  ];
  assert.deepEqual(valueOn(history, "2026-12-06"), ["sunday"]);
  assert.deepEqual(valueOn(history, "2026-12-07"), ["monday"]);
});
