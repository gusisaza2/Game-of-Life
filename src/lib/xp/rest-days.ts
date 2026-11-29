// Section 6: port days (planned rest) and storm days (the unexpected).
import { STORM_PROMPT_COUNT, STORM_PROMPT_WINDOW_DAYS } from "./constants.ts";
import { addDays, valueOn, weekdayOf } from "./dates.ts";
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

export type DatedTask = {
  id: string;
  type: "mission" | "chore";
  dueDate: Day | null;
  completed: boolean;
};

export type DeadlineShift = { id: string; from: Day; to: Day };

// Marking today as a storm pushes every open deadline from today on by one day.
// The returned list is what unmarking it needs to put back.
export function stormShifts(tasks: readonly DatedTask[], today: Day): DeadlineShift[] {
  return tasks.flatMap((task) =>
    !task.completed && task.dueDate && task.dueDate >= today
      ? [{ id: task.id, from: task.dueDate, to: addDays(task.dueDate, 1) }]
      : [],
  );
}

// Gentle, never blocking: many storms lately.
export function shouldSuggestLighterLoad(stormDays: ReadonlySet<Day>, today: Day): boolean {
  const since = addDays(today, -(STORM_PROMPT_WINDOW_DAYS - 1));
  const recent = [...stormDays].filter((day) => day >= since && day <= today);
  return recent.length >= STORM_PROMPT_COUNT;
}
