// "N times a week" habits have chosen days (Gus's decisions 5d to 5d-3). The
// days are only the plan: the streak is judged on the week's sessions, so
// moving or changing days never costs anything.
import { sameWeek, weekDays, weekdayOf } from "./dates.ts";
import type { Day, Weekday } from "./dates.ts";

// A week's planned days, from the habit's chosen weekdays. Store a week's own
// list only once it differs from this.
export function defaultWeekPlan(start: Day, chosen: readonly Weekday[], createdDay: Day): Day[] {
  return weekDays(start).filter((day) => day >= createdDay && chosen.includes(weekdayOf(day)));
}

type WeekContext = {
  plan: readonly Day[];
  completed: readonly Day[]; // this week's completion days
};

export function missedDays({ plan, completed }: WeekContext, today: Day): Day[] {
  return plan.filter((day) => day < today && !completed.includes(day));
}

// How many more days the player has to pick for the week's goal to be reachable.
export function daysStillNeeded(
  { plan, completed }: WeekContext,
  target: number,
  today: Day,
): number {
  const ahead = plan.filter((day) => day >= today && !completed.includes(day)).length;
  return Math.max(target - new Set(completed).size - ahead, 0);
}

const sorted = (days: Iterable<Day>): Day[] => [...new Set(days)].sort();

export function replacePlannedDay(plan: readonly Day[], release: Day, add: Day): Day[] {
  return sorted([...plan.filter((day) => day !== release), add]);
}

export type MoveResult =
  | { ok: true; plan: Day[] }
  | { ok: false; reason: "not_planned" | "already_done" | "other_week" | "past" | "taken" };

// Moving one session; only inside the same week, and never into the past.
export function moveSession(
  { plan, completed }: WeekContext,
  move: { from: Day; to: Day; today: Day },
): MoveResult {
  const { from, to, today } = move;
  if (!plan.includes(from)) return { ok: false, reason: "not_planned" };
  if (completed.includes(from)) return { ok: false, reason: "already_done" };
  if (!sameWeek(from, to) || !sameWeek(today, to)) return { ok: false, reason: "other_week" };
  if (to < today) return { ok: false, reason: "past" };
  if (plan.includes(to) || completed.includes(to)) return { ok: false, reason: "taken" };
  return { ok: true, plan: replacePlannedDay(plan, from, to) };
}

export type SessionPlacement =
  | { kind: "planned" } // that day was chosen
  | { kind: "extra" } // the week's goal was already met
  | { kind: "replaces_missed"; released: Day; plan: Day[] }
  | { kind: "ask_which"; options: Day[] } // then replacePlannedDay()
  | { kind: "added"; plan: Day[] }; // nothing to release

// A session being done on `day`. `completed` holds the week's earlier ones.
export function placeSession(
  week: WeekContext,
  target: number,
  day: Day,
): SessionPlacement {
  const { plan, completed } = week;
  if (plan.includes(day)) return { kind: "planned" };

  const done = new Set(completed).size;
  if (done >= target) return { kind: "extra" };

  const [missed] = missedDays(week, day);
  if (missed) {
    return { kind: "replaces_missed", released: missed, plan: replacePlannedDay(plan, missed, day) };
  }

  const ahead = plan.filter((other) => other > day && !completed.includes(other));
  const neededAfter = target - done - 1;
  if (ahead.length > neededAfter) return { kind: "ask_which", options: ahead };
  return { kind: "added", plan: sorted([...plan, day]) };
}

// Changing the habit's days applies at once: what was done stays, and the new
// days count from today on.
export function applyNewChosenDays(
  start: Day,
  chosen: readonly Weekday[],
  options: { createdDay: Day; today: Day; completed: readonly Day[] },
): Day[] {
  const ahead = defaultWeekPlan(start, chosen, options.createdDay).filter(
    (day) => day >= options.today,
  );
  return sorted([...options.completed, ...ahead]);
}
