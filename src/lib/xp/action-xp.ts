// Section 4: what one action pays. Always whole numbers, never capped.
import { DIFFICULTY_MULTIPLIER, PLANNED_MULTIPLIER, XP_BASE } from "./constants.ts";
import type { Day } from "./dates.ts";

export type Difficulty = keyof typeof DIFFICULTY_MULTIPLIER;

export type Action =
  | { type: "mission"; difficulty: Difficulty; planned: boolean }
  | { type: "chore"; planned: boolean }
  | { type: "habit" }
  | { type: "event" };

export function actionXp(action: Action): number {
  switch (action.type) {
    case "mission": {
      const base = XP_BASE.mission * DIFFICULTY_MULTIPLIER[action.difficulty];
      return action.planned ? Math.round(base * PLANNED_MULTIPLIER) : base;
    }
    case "chore":
      return action.planned ? Math.round(XP_BASE.chore * PLANNED_MULTIPLIER) : XP_BASE.chore;
    case "habit":
      return XP_BASE.habit;
    case "event":
      return XP_BASE.event;
  }
}

// "Planned" for the XP bonus: created -- or brought back -- on an earlier day
// than the one it is completed on. The latest of the two is what counts.
// (Not the same idea as "planned for today" in the area rings.)
export function isPlanned(
  task: { createdDay: Day; reactivatedDay?: Day | null },
  completionDay: Day,
): boolean {
  const since =
    task.reactivatedDay && task.reactivatedDay > task.createdDay
      ? task.reactivatedDay
      : task.createdDay;
  return since < completionDay;
}
