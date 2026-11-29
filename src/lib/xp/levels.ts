// Section 5: one bar, levels 0 to 16. Stages are names only.
import { MAX_LEVEL } from "./constants.ts";
import { roundTo } from "./math.ts";

// E(n): the expected day, in XP, on the way to level n.
export function expectedDayXp(level: number): number {
  return 75 + 15 * (level - 1);
}

// XP(n): what it takes to go from level n-1 to level n (0.7 x E(n) x n).
export function xpForLevel(level: number): number {
  return Math.max(50, roundTo((7 * expectedDayXp(level) * level) / 10, 25));
}

// T[n] = total XP needed to reach level n; T[0] = 0.
export const LEVEL_THRESHOLDS: readonly number[] = Array.from({ length: MAX_LEVEL }).reduce<
  number[]
>((totals, _, index) => [...totals, totals[index] + xpForLevel(index + 1)], [0]);

export function computedLevel(totalXp: number): number {
  let level = 0;
  while (level < MAX_LEVEL && totalXp >= LEVEL_THRESHOLDS[level + 1]) level++;
  return level;
}

// The stored level never goes down, even if an undo drops the total.
export function nextPlayerLevel(storedLevel: number, totalXp: number): number {
  return Math.max(storedLevel, computedLevel(totalXp));
}

export function currentExpectedDayXp(level: number): number {
  return expectedDayXp(Math.min(level + 1, MAX_LEVEL));
}

export type Stage = "Stability" | "Momentum" | "Growth" | "Balance" | "Healthy Life";

export function stageOf(level: number): Stage {
  if (level <= 3) return "Stability";
  if (level <= 6) return "Momentum";
  if (level <= 9) return "Growth";
  if (level <= 12) return "Balance";
  return "Healthy Life";
}

export type LevelProgress =
  | { kind: "max"; level: number; fill: 1 }
  // Below the current level's own threshold (after an undo): show what it takes
  // to get back there. The level itself stays.
  | { kind: "recovering"; level: number; remaining: number; fill: 0 }
  | {
      kind: "climbing";
      level: number;
      earned: number;
      needed: number;
      remaining: number;
      fill: number;
    };

export function levelProgress(level: number, totalXp: number): LevelProgress {
  if (level >= MAX_LEVEL) return { kind: "max", level: MAX_LEVEL, fill: 1 };
  const floor = LEVEL_THRESHOLDS[level];
  if (totalXp < floor) {
    return { kind: "recovering", level, remaining: floor - totalXp, fill: 0 };
  }
  const needed = LEVEL_THRESHOLDS[level + 1] - floor;
  const earned = totalXp - floor;
  return {
    kind: "climbing",
    level,
    earned,
    needed,
    remaining: Math.max(needed - earned, 0),
    fill: Math.min(earned / needed, 1),
  };
}

// Section 12: the one-time conversion from v1.
export function migrationXp(v1TotalXp: number): number {
  return Math.round(v1TotalXp * 10);
}
