import assert from "node:assert/strict";
import { test } from "node:test";
import { WEEKDAYS, addDays, weekDays } from "../../src/lib/xp/dates.ts";
import type { Day } from "../../src/lib/xp/dates.ts";
import {
  closeHabitDay,
  closeHabitWeek,
  completeHabit,
  evaluateHabit,
  weeklySessionsLeftNotice,
  weeklyTarget,
} from "../../src/lib/xp/habit-streak.ts";
import type { HabitFrequency } from "../../src/lib/xp/habit-streak.ts";
import { dayKind } from "../../src/lib/xp/rest-days.ts";
import type { DayKind, RestCalendar } from "../../src/lib/xp/rest-days.ts";
import { graceNoticeActive, missStreak, newStreak } from "../../src/lib/xp/streak.ts";
import type { StreakState } from "../../src/lib/xp/streak.ts";

const MONDAY = "2026-11-30";
const LONG_AGO = "2026-01-01";
const DAILY: HabitFrequency = { mode: "fixed_days", days: WEEKDAYS };
const MWF: HabitFrequency = { mode: "fixed_days", days: ["monday", "wednesday", "friday"] };
const THREE: HabitFrequency = { mode: "times_per_week", times: 3 };

const noRest: RestCalendar = { portDays: [], stormDays: new Set() };

// Completes the habit on each given day, in order.
function complete(
  state: StreakState,
  days: Day[],
  options: { frequency?: HabitFrequency; kind?: DayKind; createdDay?: Day; before?: Day[] } = {},
) {
  const done = [...(options.before ?? [])];
  const bonuses: [number, number][] = [];
  let xp = 0;
  for (const day of days) {
    const step = completeHabit(state, {
      frequency: options.frequency ?? DAILY,
      createdDay: options.createdDay ?? LONG_AGO,
      day,
      xp: 25,
      kind: options.kind ?? "normal",
      completedDaysBefore: done,
    });
    state = step.state;
    xp += step.xpAwarded + (step.bonus?.amount ?? 0);
    if (step.bonus) bonuses.push([step.bonus.milestone, step.bonus.amount]);
    done.push(day);
  }
  return { state, bonuses, xp };
}

const consecutive = (count: number, from: Day = MONDAY) =>
  Array.from({ length: count }, (_, i) => addDays(from, i));

const at = (count: number, extra: Partial<StreakState> = {}): StreakState => ({
  ...newStreak(),
  count,
  maxMilestonePaid: count,
  ...extra,
});

const twoMisses = (state: StreakState) => missStreak(missStreak(state));

// --- Spec section 13: daily habit ---

test("three days in a row pay +25 on the third", () => {
  assert.deepEqual(complete(newStreak(), consecutive(3)).bonuses, [[3, 25]]);
});

test("days 1 to 5 pay +25 and +15: 165 XP in all", () => {
  const run = complete(newStreak(), consecutive(5));
  assert.deepEqual(run.bonuses, [
    [3, 25],
    [5, 15],
  ]);
  assert.equal(run.xp, 165);
});

test("every milestone of a daily habit pays the reference table (section 7.4)", () => {
  assert.deepEqual(complete(newStreak(), consecutive(150)).bonuses, [
    [3, 25],
    [5, 15],
    [7, 15],
    [10, 25],
    [14, 30],
    [21, 55],
    [30, 70],
    [45, 115],
    [66, 160],
    [100, 255],
    [150, 375],
  ]);
});

test("one miss is grace: the count stays and the notice shows", () => {
  const state = missStreak(at(5));
  assert.equal(state.count, 5);
  assert.equal(state.missesInRow, 1);
  assert.equal(graceNoticeActive(state), true);
});

test("two misses in a row drop one milestone", () => {
  assert.equal(twoMisses(at(5)).count, 3);
  assert.equal(twoMisses(at(12)).count, 10);
  assert.equal(twoMisses(at(10)).count, 7);
  assert.equal(twoMisses(at(2)).count, 0);
});

test("a milestone is paid once: back at 5 pays nothing, 7 pays", () => {
  const dropped = twoMisses(at(5));
  assert.equal(dropped.count, 3);
  const backToFive = complete(dropped, consecutive(2));
  assert.equal(backToFive.state.count, 5);
  assert.deepEqual(backToFive.bonuses, []);
  const toSeven = complete(backToFive.state, consecutive(2, addDays(MONDAY, 2)), {
    before: consecutive(2),
  });
  // 4 completions x 25 = 100 pending -> 30.
  assert.deepEqual(toSeven.bonuses, [[7, 30]]);
});

test("a port day without completing changes nothing", () => {
  const state = at(5, { missesInRow: 1 });
  assert.deepEqual(closeHabitDay(state, { scheduled: true, completed: false, kind: "port" }), state);
});

test("Mon-Wed-Fri habit: an unfinished Tuesday changes nothing", () => {
  const tuesday = addDays(MONDAY, 1);
  const state = evaluateHabit(
    at(5),
    { frequencies: [{ effectiveFrom: LONG_AGO, value: MWF }], createdDay: LONG_AGO, completedDays: new Set(), calendar: noRest },
    tuesday,
    addDays(tuesday, 1),
  );
  assert.deepEqual(state, at(5));
});

test("a second completion on the same day counts for nothing", () => {
  const first = complete(newStreak(), [MONDAY]);
  const again = complete(first.state, [MONDAY], { before: [MONDAY] });
  assert.deepEqual(again.state, first.state);
  assert.equal(again.xp, 0);
});

test("a habit is only judged from the day it was created", () => {
  const state = evaluateHabit(
    at(5),
    { frequencies: [{ effectiveFrom: MONDAY, value: DAILY }], createdDay: MONDAY, completedDays: new Set(), calendar: noRest },
    "2026-11-01",
    MONDAY,
  );
  assert.deepEqual(state, at(5));
});

test("today is never judged", () => {
  const history = { frequencies: [{ effectiveFrom: LONG_AGO, value: DAILY }], createdDay: LONG_AGO, completedDays: new Set<Day>(), calendar: noRest };
  assert.equal(evaluateHabit(at(5), history, MONDAY, MONDAY).missesInRow, 0);
  assert.equal(evaluateHabit(at(5), history, MONDAY, addDays(MONDAY, 1)).missesInRow, 1);
});

// --- Spec section 13: three times a week ---

const week = weekDays(MONDAY);
const nextWeek = addDays(MONDAY, 7);

function weeklyRun(state: StreakState, sessions: Day[], stormDays: Day[] = []) {
  const after = complete(state, sessions, { frequency: THREE }).state;
  return evaluateHabit(
    after,
    {
      frequencies: [{ effectiveFrom: LONG_AGO, value: THREE }],
      createdDay: LONG_AGO,
      completedDays: new Set(sessions),
      calendar: { portDays: [], stormDays: new Set(stormDays) },
    },
    MONDAY,
    nextWeek,
  );
}

test("three sessions: count +3 and no miss", () => {
  const state = weeklyRun(newStreak(), [week[0], week[2], week[4]]);
  assert.equal(state.count, 3);
  assert.equal(state.missesInRow, 0);
});

test("two sessions and no storm: a miss", () => {
  assert.equal(weeklyRun(newStreak(), [week[0], week[2]]).missesInRow, 1);
});

test("two sessions and one storm day: no miss", () => {
  assert.equal(weeklyRun(newStreak(), [week[0], week[2]], [week[4]]).missesInRow, 0);
});

// --- Gus's decisions ---

test("1: short streaks drop to zero, and a long absence zeroes any streak", () => {
  assert.equal(twoMisses(at(3)).count, 0);
  const history = { frequencies: [{ effectiveFrom: LONG_AGO, value: DAILY }], createdDay: LONG_AGO, completedDays: new Set<Day>(), calendar: noRest };
  assert.equal(evaluateHabit(at(66), history, MONDAY, addDays(MONDAY, 17)).count, 3);
  assert.equal(evaluateHabit(at(66), history, MONDAY, addDays(MONDAY, 18)).count, 0);
});

test("2: storm XP waits for the next bonus, port XP does not; neither moves the counter", () => {
  const storm = complete(at(5), [MONDAY], { kind: "storm" });
  assert.deepEqual(storm.state, at(5, { xpSinceLastPaid: 25 }));
  assert.equal(storm.xp, 25);
  const port = complete(at(5), [MONDAY], { kind: "port" });
  assert.deepEqual(port.state, at(5));
  assert.equal(port.xp, 25);
});

test("2b: a port-day session meets the week but adds nothing to the streak", () => {
  const sunday = week[6];
  const normal = complete(at(10, { missesInRow: 1 }), [week[0], week[2]], { frequency: THREE });
  assert.equal(normal.state.missesInRow, 1);
  const port = complete(normal.state, [sunday], {
    frequency: THREE,
    kind: "port",
    before: [week[0], week[2]],
  });
  assert.equal(port.state.count, 12);
  assert.equal(port.state.xpSinceLastPaid, 50);
  assert.equal(port.state.missesInRow, 0);
  assert.equal(closeHabitWeek(port.state, { sessions: 3, target: 3, hadStorm: false }).missesInRow, 0);
});

test("3: the creation week has a proportional goal", () => {
  assert.deepEqual(
    week.map((created) => weeklyTarget(3, created, MONDAY)),
    [3, 2, 2, 1, 1, 0, 0],
  );
  assert.equal(weeklyTarget(3, week[5], nextWeek), 3);
});

test("3: falling short of that goal is a miss; a goal of 0 cannot fail", () => {
  const judge = (createdDay: Day) =>
    evaluateHabit(
      newStreak(),
      { frequencies: [{ effectiveFrom: createdDay, value: THREE }], createdDay, completedDays: new Set(), calendar: noRest },
      createdDay,
      nextWeek,
    ).missesInRow;
  assert.equal(judge(week[3]), 1); // Thursday: goal 1
  assert.equal(judge(week[5]), 0); // Saturday: no goal
});

test("7: a storm marked after completing leaves the counter and bonus in place", () => {
  const morning = complete(at(6, { maxMilestonePaid: 5, xpSinceLastPaid: 25 }), [MONDAY]);
  assert.equal(morning.state.count, 7);
  assert.deepEqual(morning.bonuses, [[7, 15]]);
  // Marking the storm afterwards touches nothing; closing the day adds no miss.
  const closed = closeHabitDay(morning.state, { scheduled: true, completed: true, kind: "storm" });
  assert.deepEqual(closed, morning.state);
});

test("revoking a storm: re-applying the day's completion makes it count", () => {
  const before = at(5);
  assert.equal(complete(before, [MONDAY], { kind: "storm" }).state.count, 5);
  assert.equal(complete(before, [MONDAY], { kind: "normal" }).state.count, 6);
});

test("8: one of three each week does drop the streak", () => {
  let state = at(10);
  const history = (done: Day[]) => ({ frequencies: [{ effectiveFrom: LONG_AGO, value: THREE }], createdDay: LONG_AGO, completedDays: new Set(done), calendar: noRest });
  const seen: [number, number][] = [];
  for (let i = 0; i < 3; i++) {
    const start = addDays(MONDAY, i * 7);
    state = complete(state, [start], { frequency: THREE }).state;
    state = evaluateHabit(state, history([start]), start, addDays(start, 7));
    seen.push([state.count, state.missesInRow]);
  }
  assert.deepEqual(seen, [
    [11, 1],
    [10, 0],
    [11, 1],
  ]);
});

test("8: an unmet storm week neither adds nor clears a miss", () => {
  const state = at(10, { missesInRow: 1 });
  assert.deepEqual(closeHabitWeek(state, { sessions: 1, target: 3, hadStorm: true }), state);
});

test("a fixed-days habit done on an unscheduled day: XP waits, counter stays", () => {
  const tuesday = addDays(MONDAY, 1);
  const run = complete(at(5), [tuesday], { frequency: MWF });
  assert.deepEqual(run.state, at(5, { xpSinceLastPaid: 25 }));
});

test("a day that is both port and storm counts as port", () => {
  const calendar: RestCalendar = {
    portDays: [{ effectiveFrom: LONG_AGO, value: ["monday"] }],
    stormDays: new Set([MONDAY]),
  };
  assert.equal(dayKind(MONDAY, calendar), "port");
});

test("the weekly notice starts on Thursday", () => {
  assert.equal(weeklySessionsLeftNotice(week[2], 3, 1), 0);
  assert.equal(weeklySessionsLeftNotice(week[3], 3, 1), 2);
  assert.equal(weeklySessionsLeftNotice(week[6], 3, 3), 0);
});

test("a frequency change applies from its own Monday", () => {
  const state = evaluateHabit(
    at(5),
    {
      frequencies: [
        { effectiveFrom: LONG_AGO, value: MWF },
        { effectiveFrom: nextWeek, value: DAILY },
      ],
      createdDay: LONG_AGO,
      completedDays: new Set(),
      calendar: noRest,
    },
    week[1], // Tuesday, still Mon-Wed-Fri
    week[2],
  );
  assert.equal(state.missesInRow, 0);
});
