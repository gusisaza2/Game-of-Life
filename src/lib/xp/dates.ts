// Calendar-day arithmetic on "YYYY-MM-DD" strings that are already in the
// player's timezone. Pure UTC math: no real-world timezone is involved, so
// adding days can never land on the wrong day (see CLAUDE.md's day-boundary
// outage). Weeks run Monday to Sunday.

export type Day = string;

export const WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

export type Weekday = (typeof WEEKDAYS)[number];

const DAY_MS = 86_400_000;
// A guard against a date bug turning a loop into an endless one.
const MAX_RANGE_DAYS = 3660;

function toUtcMs(day: Day): number {
  const [year, month, date] = day.split("-").map(Number);
  const ms = Date.UTC(year, month - 1, date);
  if (Number.isNaN(ms)) throw new Error(`Invalid day: ${day}`);
  return ms;
}

export function addDays(day: Day, amount: number): Day {
  return new Date(toUtcMs(day) + amount * DAY_MS).toISOString().slice(0, 10);
}

export function diffDays(from: Day, to: Day): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / DAY_MS);
}

export function weekdayOf(day: Day): Weekday {
  // getUTCDay() counts from Sunday.
  return WEEKDAYS[(new Date(toUtcMs(day)).getUTCDay() + 6) % 7];
}

export function weekStart(day: Day): Day {
  return addDays(day, -WEEKDAYS.indexOf(weekdayOf(day)));
}

export function weekDays(start: Day): Day[] {
  return WEEKDAYS.map((_, index) => addDays(start, index));
}

export function sameWeek(a: Day, b: Day): boolean {
  return weekStart(a) === weekStart(b);
}

export function nextMonday(day: Day): Day {
  return addDays(weekStart(day), 7);
}

// Every day from `from` up to, but not including, `toExclusive`.
export function daysUntil(from: Day, toExclusive: Day): Day[] {
  const total = diffDays(from, toExclusive);
  if (total > MAX_RANGE_DAYS) throw new Error(`Day range too long: ${from} to ${toExclusive}`);
  return Array.from({ length: Math.max(total, 0) }, (_, index) => addDays(from, index));
}

// A setting that changes over time (port days, a habit's frequency).
export type Versioned<T> = { effectiveFrom: Day; value: T };

export function valueOn<T>(history: readonly Versioned<T>[], day: Day): T | undefined {
  let best: Versioned<T> | undefined;
  for (const version of history) {
    if (version.effectiveFrom <= day && (!best || version.effectiveFrom >= best.effectiveFrom)) {
      best = version;
    }
  }
  return best?.value;
}
