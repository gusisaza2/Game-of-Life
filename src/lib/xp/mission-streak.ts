// Section 7.3: one streak of "days with progress" for the whole game.
import { daysUntil } from "./dates.ts";
import type { Day } from "./dates.ts";
import { dayKind } from "./rest-days.ts";
import type { DayKind, RestCalendar } from "./rest-days.ts";
import { addStreakXp, advanceStreak, clearMisses, missStreak } from "./streak.ts";
import type { MilestoneBonus, StreakState, StreakStep } from "./streak.ts";

export type MissionCompletion = {
  xp: number;
  kind: DayKind; // the day's kind at the moment of completing
};

// Applied to a state already evaluated up to today (evaluateMissionStreak).
// `dayAlreadyCounted`: an earlier mission today already moved the counter.
export function completeMission(
  state: StreakState,
  completion: MissionCompletion & { dayAlreadyCounted: boolean },
): StreakStep {
  if (completion.kind === "port") return { state, bonus: null };
  const withXp = addStreakXp(state, completion.xp); // every mission's XP adds up
  if (completion.kind === "storm" || completion.dayAlreadyCounted) {
    return { state: withXp, bonus: null };
  }
  return advanceStreak(clearMisses(withXp));
}

// Rebuilds a day from the state it started with. Needed to undo one mission:
// others from the same day may still count, and may now be the one that pays.
export function replayMissionDay<T extends MissionCompletion>(
  stateBeforeDay: StreakState,
  completions: readonly T[],
): { state: StreakState; bonuses: { completion: T; bonus: MilestoneBonus }[] } {
  let state = stateBeforeDay;
  let counted = false;
  const bonuses: { completion: T; bonus: MilestoneBonus }[] = [];
  for (const completion of completions) {
    const step = completeMission(state, { ...completion, dayAlreadyCounted: counted });
    state = step.state;
    counted ||= completion.kind === "normal";
    if (step.bonus) bonuses.push({ completion, bonus: step.bonus });
  }
  return { state, bonuses };
}

export function closeMissionDay(
  state: StreakState,
  day: { kind: DayKind; hadMission: boolean; hasActiveGoals: boolean },
): StreakState {
  const missed = day.kind === "normal" && day.hasActiveGoals && !day.hadMission;
  return missed ? missStreak(state) : state;
}

export function evaluateMissionStreak(
  state: StreakState,
  history: {
    missionDays: ReadonlySet<Day>;
    calendar: RestCalendar;
    hasActiveGoalsOn: (day: Day) => boolean;
  },
  from: Day,
  today: Day,
): StreakState {
  return daysUntil(from, today).reduce(
    (current, day) =>
      closeMissionDay(current, {
        kind: dayKind(day, history.calendar),
        hadMission: history.missionDays.has(day),
        hasActiveGoals: history.hasActiveGoalsOn(day),
      }),
    state,
  );
}
