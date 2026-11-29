// XP system v2 -- docs/xp_system_v2.md section 3. Nothing in the app uses
// this folder yet: the cutover from v1 is a separate step.

export const TZ = "America/Bogota";

export const XP_BASE = {
  mission: 50, // Difficulty Normal
  habit: 25, // per completion
  chore: 10,
  event: 25, // an event marked as happened
} as const;

export const DIFFICULTY_MULTIPLIER = {
  easy: 0.5, // 25 XP
  normal: 1.0, // 50 XP (default)
  hard: 1.5, // 75 XP
} as const;

export const DIFFICULTY_HELP = {
  easy: "Less than 30 minutes",
  normal: "One work session",
  hard: "Several hours, or something that takes a lot out of you",
} as const;

export const PLANNED_MULTIPLIER = 1.2; // missions and chores only

export const MAX_LEVEL = 16;

export const STREAK_MILESTONES = [3, 5, 7, 10, 14, 21, 30, 45, 66, 100, 150] as const;
export const STREAK_BONUS_RATE = 0.3;
export const STREAK_BONUS_ROUND = 5;
export const FORGED_HABIT_MILESTONE = 66; // "Hábito forjado", a label only

export const HITO_CLOSE_RATE = 0.1;
export const GOAL_CLOSE_RATE = 0.15;
export const CLOSE_BONUS_ROUND = 5;

export const OVERLOAD_PLAN_WARNING = 1.3; // x expected day of the current level
export const OVERLOAD_DAY_STATE = 1.5; // x expected day of the current level
export const OVERLOAD_PATTERN_DAYS = 3; // days above 150% in one week
export const STORM_PROMPT_COUNT = 4; // storms within the window
export const STORM_PROMPT_WINDOW_DAYS = 14;
