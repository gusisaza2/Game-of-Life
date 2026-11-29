// Section 7.2: one streak per habit.
import { daysUntil, diffDays, sameWeek, valueOn, weekDays, weekStart, weekdayOf } from "./dates.ts";
import type { Day, Versioned, Weekday } from "./dates.ts";
import { dayKind } from "./rest-days.ts";
import type { DayKind, RestCalendar } from "./rest-days.ts";
import { addStreakXp, advanceStreak, clearMisses, missStreak } from "./streak.ts";
import type { StreakState, StreakStep } from "./streak.ts";

export type HabitFrequency =
  | { mode: "fixed_days"; days: readonly Weekday[] } // daily = all seven
  | { mode: "times_per_week"; times: number };

// A weekly habit's goal for one week. The week it was created in gets a
// proportional goal: floor(times x days left, creation day included / 7).
export function weeklyTarget(times: number, createdDay: Day, start: Day): number {
  const daysBefore = diffDays(start, createdDay);
  if (daysBefore <= 0) return times;
  if (daysBefore >= 7) return 0;
  return Math.floor((times * (7 - daysBefore)) / 7);
}

export type HabitCompletion = {
  frequency: HabitFrequency;
  createdDay: Day;
  day: Day;
  xp: number;
  kind: DayKind; // the day's kind at the moment of completing
  completedDaysBefore: readonly Day[]; // this habit's earlier completion days
};

export type HabitStep = StreakStep & { xpAwarded: number };

// Applied the moment the habit is checked off, to a state already evaluated up
// to today (evaluateHabit), so older misses land first. To undo, restore the
// state that was passed in.
export function completeHabit(state: StreakState, completion: HabitCompletion): HabitStep {
  const { frequency, createdDay, day, xp, kind, completedDaysBefore } = completion;

  // Several completions on one day count once, for XP and for the streak.
  if (completedDaysBefore.includes(day)) return { state, bonus: null, xpAwarded: 0 };

  // Only a met week clears a weekly habit's miss. Every session counts toward
  // the week, including those on port and storm days.
  let metWeek = false;
  if (frequency.mode === "times_per_week") {
    const earlier = new Set(completedDaysBefore.filter((other) => sameWeek(other, day)));
    const target = weeklyTarget(frequency.times, createdDay, weekStart(day));
    metWeek = target > 0 && earlier.size + 1 >= target;
  }
  const settle = (next: StreakState) => (metWeek ? clearMisses(next) : next);
  const unchanged = (next: StreakState): HabitStep => ({
    state: settle(next),
    bonus: null,
    xpAwarded: xp,
  });

  // Port day: normal XP for the level, nothing for the streak.
  if (kind === "port") return unchanged(state);

  const withXp = addStreakXp(state, xp);
  // Storm day: the counter is frozen, the XP waits for the next bonus.
  if (kind === "storm") return unchanged(withXp);

  if (frequency.mode === "fixed_days") {
    if (!frequency.days.includes(weekdayOf(day))) return unchanged(withXp);
    return { ...advanceStreak(clearMisses(withXp)), xpAwarded: xp };
  }

  const step = advanceStreak(withXp);
  return { state: settle(step.state), bonus: step.bonus, xpAwarded: xp };
}

export function closeHabitDay(
  state: StreakState,
  day: { scheduled: boolean; completed: boolean; kind: DayKind },
): StreakState {
  return day.scheduled && !day.completed && day.kind === "normal" ? missStreak(state) : state;
}

export function closeHabitWeek(
  state: StreakState,
  week: { sessions: number; target: number; hadStorm: boolean },
): StreakState {
  if (week.target <= 0) return state;
  if (week.sessions >= week.target) return clearMisses(state);
  // An unmet week with a storm neither adds a miss nor clears one.
  return week.hadStorm ? state : missStreak(state);
}

export type HabitHistory = {
  frequencies: readonly Versioned<HabitFrequency>[]; // first one from createdDay
  createdDay: Day;
  completedDays: ReadonlySet<Day>;
  calendar: RestCalendar;
};

// Looks for misses in every closed day from `from` up to yesterday. Today is
// never judged. A weekly habit is judged when its Sunday is closed.
export function evaluateHabit(
  state: StreakState,
  history: HabitHistory,
  from: Day,
  today: Day,
): StreakState {
  const start = from > history.createdDay ? from : history.createdDay;
  return daysUntil(start, today).reduce((current, day) => {
    const frequency = valueOn(history.frequencies, day);
    if (!frequency) return current;

    if (frequency.mode === "fixed_days") {
      return closeHabitDay(current, {
        scheduled: frequency.days.includes(weekdayOf(day)),
        completed: history.completedDays.has(day),
        kind: dayKind(day, history.calendar),
      });
    }

    if (weekdayOf(day) !== "sunday") return current;
    const week = weekDays(weekStart(day));
    return closeHabitWeek(current, {
      sessions: week.filter((other) => history.completedDays.has(other)).length,
      target: weeklyTarget(frequency.times, history.createdDay, week[0]),
      hadStorm: week.some((other) => history.calendar.stormDays.has(other)),
    });
  }, state);
}

// Thursday onwards: "N sessions to go". 0 means no notice.
export function weeklySessionsLeftNotice(today: Day, target: number, sessions: number): number {
  const thursdayOrLater = diffDays(weekStart(today), today) >= 3;
  return thursdayOrLater ? Math.max(target - sessions, 0) : 0;
}
