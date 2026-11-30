// Section 6: port days (planned rest) and storm days (the unexpected).
import { STORM_PROMPT_COUNT, STORM_PROMPT_WINDOW_DAYS, STORM_SHIFT_DAYS } from "./constants.ts";
import { addDays, nextMonday, valueOn, weekdayOf } from "./dates.ts";
import type { Day, Versioned, Weekday } from "./dates.ts";

export type DayKind = "normal" | "port" | "storm";

export type RestCalendar = {
  portDays: readonly Versioned<readonly Weekday[]>[];
  stormDays: ReadonlySet<Day>;
};

export function isPortDay(day: Day, calendar: RestCalendar): boolean {
  return valueOn(calendar.portDays, day)?.includes(weekdayOf(day)) ?? false;
}

// How a day treats streaks. A storm marked on a port day still counts as a
// port day (it was already planned rest); deadlines shift either way.
export function dayKind(day: Day, calendar: RestCalendar): DayKind {
  if (isPortDay(day, calendar)) return "port";
  return calendar.stormDays.has(day) ? "storm" : "normal";
}

export function isValidPortDays(days: readonly Weekday[]): boolean {
  return days.length >= 1 && days.length <= 2 && new Set(days).size === days.length;
}

// The first choice counts from the day it is made (D18); changing it later
// waits for the next Monday.
export function portDaysEffectiveFrom(
  history: readonly Versioned<readonly Weekday[]>[],
  today: Day,
): Day {
  return history.some((version) => version.effectiveFrom <= today) ? nextMonday(today) : today;
}

export type DatedTask = {
  id: string;
  type: "mission" | "chore";
  dueDate: Day | null;
  completed: boolean;
  eventDay?: Day | null; // the day of the upcoming event it prepares for
};

export type DeadlineShift = { id: string; from: Day; to: Day };

export type StormPlan = {
  shifts: DeadlineShift[]; // moved right away
  atCap: DeadlineShift[]; // preparations the player decides on, one by one
};

// Marking today as a storm pushes the open deadlines of the next days back by
// one (D14). A preparation that would land on its event's day or later does not
// move on its own (D15). The returned lists are what unmarking needs.
export function stormShifts(tasks: readonly DatedTask[], today: Day): StormPlan {
  const last = addDays(today, STORM_SHIFT_DAYS - 1);
  const plan: StormPlan = { shifts: [], atCap: [] };
  for (const task of tasks) {
    const due = task.dueDate;
    if (task.completed || !due || due < today || due > last) continue;
    const shift = { id: task.id, from: due, to: addDays(due, 1) };
    // An event whose day already passed no longer limits anything.
    const capped = !!task.eventDay && task.eventDay >= today && shift.to >= task.eventDay;
    (capped ? plan.atCap : plan.shifts).push(shift);
  }
  return plan;
}

// Gentle, never blocking: many storms lately.
export function shouldSuggestLighterLoad(stormDays: ReadonlySet<Day>, today: Day): boolean {
  const since = addDays(today, -(STORM_PROMPT_WINDOW_DAYS - 1));
  const recent = [...stormDays].filter((day) => day >= since && day <= today);
  return recent.length >= STORM_PROMPT_COUNT;
}
