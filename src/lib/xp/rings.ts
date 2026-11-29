// Section 10's daily ring, plus the five area rings Gus kept: each one is the
// XP earned out of the XP planned for that area today. Information only.
import { OVERLOAD_DAY_STATE } from "./constants.ts";
import { weekdayOf } from "./dates.ts";
import type { Day } from "./dates.ts";
import type { HabitFrequency } from "./habit-streak.ts";
import { currentExpectedDayXp } from "./levels.ts";
import { percentOf } from "./math.ts";
import type { DayKind } from "./rest-days.ts";

// A mission or chore is planned for a day when it is due that day or has a work
// block that day. Being overdue is not enough.
export function isTaskPlannedOn(
  task: { dueDate: Day | null; blockDays: readonly Day[] },
  day: Day,
): boolean {
  return task.dueDate === day || task.blockDays.includes(day);
}

// Habits are not pending on port or storm days. A weekly habit is planned on
// the days in its plan for that week.
export function isHabitPlannedOn(
  frequency: HabitFrequency,
  day: Day,
  kind: DayKind,
  weekPlan: readonly Day[] = [],
): boolean {
  if (kind !== "normal") return false;
  return frequency.mode === "fixed_days"
    ? frequency.days.includes(weekdayOf(day))
    : weekPlan.includes(day);
}

export type RingItem = {
  areaId: string;
  planned: boolean; // part of today's plan as it stands now
  projectedXp: number; // what it would pay if completed today
  earnedXp: number | null; // what it paid today; null while open
};

export type AreaRing = {
  expected: number;
  achieved: number;
  extra: number; // earned today outside the plan
  fill: number | null; // null: nothing planned, drawn as "no plan"
};

export function areaRings(
  areaIds: readonly string[],
  items: readonly RingItem[],
): Record<string, AreaRing> {
  return Object.fromEntries(
    areaIds.map((areaId) => {
      let expected = 0;
      let achieved = 0;
      let extra = 0;
      for (const item of items) {
        if (item.areaId !== areaId) continue;
        if (item.planned) {
          expected += item.earnedXp ?? item.projectedXp;
          achieved += item.earnedXp ?? 0;
        } else {
          extra += item.earnedXp ?? 0;
        }
      }
      const fill = expected > 0 ? Math.min(achieved / expected, 1) : null;
      return [areaId, { expected, achieved, extra, fill }];
    }),
  );
}

export type DailyRing = {
  expected: number;
  fill: number;
  complete: boolean; // celebrated at 100%
  overloaded: boolean; // above 150%: a different look, no extra celebration
};

// `actionXpToday` leaves out streak and closing bonuses.
export function dailyRing(actionXpToday: number, level: number): DailyRing {
  const expected = currentExpectedDayXp(level);
  return {
    expected,
    fill: Math.min(actionXpToday / expected, 1),
    complete: actionXpToday >= expected,
    overloaded: actionXpToday > percentOf(expected, OVERLOAD_DAY_STATE),
  };
}
