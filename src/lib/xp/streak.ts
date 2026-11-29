// Section 7.1: the mechanics both kinds of streak share.
import { STREAK_BONUS_RATE, STREAK_BONUS_ROUND, STREAK_MILESTONES } from "./constants.ts";
import { percentOf, roundTo } from "./math.ts";

export type StreakState = {
  count: number;
  maxMilestonePaid: number;
  xpSinceLastPaid: number; // action XP waiting to be turned into a bonus
  missesInRow: number;
};

export type MilestoneBonus = { milestone: number; amount: number };

export type StreakStep = { state: StreakState; bonus: MilestoneBonus | null };

export function newStreak(): StreakState {
  return { count: 0, maxMilestonePaid: 0, xpSinceLastPaid: 0, missesInRow: 0 };
}

export function addStreakXp(state: StreakState, xp: number): StreakState {
  return { ...state, xpSinceLastPaid: state.xpSinceLastPaid + xp };
}

export function clearMisses(state: StreakState): StreakState {
  return state.missesInRow === 0 ? state : { ...state, missesInRow: 0 };
}

// One more unit. A milestone pays only the first time this streak reaches it.
// Clearing misses is the caller's call: weekly habits do it differently.
export function advanceStreak(state: StreakState): StreakStep {
  const count = state.count + 1;
  const isMilestone = (STREAK_MILESTONES as readonly number[]).includes(count);
  if (!isMilestone || count <= state.maxMilestonePaid) {
    return { state: { ...state, count }, bonus: null };
  }
  const amount = roundTo(percentOf(state.xpSinceLastPaid, STREAK_BONUS_RATE), STREAK_BONUS_ROUND);
  return {
    state: { ...state, count, maxMilestonePaid: count, xpSinceLastPaid: 0 },
    bonus: amount > 0 ? { milestone: count, amount } : null,
  };
}

// The largest milestone strictly below `count`; 0 when there is none.
export function previousMilestone(count: number): number {
  return [...STREAK_MILESTONES].reverse().find((milestone) => milestone < count) ?? 0;
}

// First miss: grace. Second in a row: down one milestone. Pending XP is kept.
export function missStreak(state: StreakState): StreakState {
  if (state.missesInRow + 1 < 2) return { ...state, missesInRow: state.missesInRow + 1 };
  return { ...state, count: previousMilestone(state.count), missesInRow: 0 };
}

export function graceNoticeActive(state: StreakState): boolean {
  return state.missesInRow === 1 && state.count > 0;
}
