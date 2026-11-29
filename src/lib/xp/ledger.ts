// Sections 8, 9 and 11: the ledger is the only source of XP.
import { CLOSE_BONUS_ROUND, GOAL_CLOSE_RATE, HITO_CLOSE_RATE } from "./constants.ts";
import type { Day } from "./dates.ts";
import { percentOf, roundTo } from "./math.ts";

export const ACTION_SOURCES = ["mission", "habit", "chore", "event"] as const;

export type XpSource =
  | (typeof ACTION_SOURCES)[number]
  | "habit_streak"
  | "mission_streak"
  | "hito_close"
  | "goal_close"
  | "migration"; // only the one-time conversion from v1

export type XpLedgerEntry = {
  id: string;
  player_id: string;
  source: XpSource;
  amount: number; // whole, above 0
  day: Day;
  task_id?: string;
  habit_id?: string;
  hito_id?: string;
  goal_id?: string;
  milestone?: number; // streak bonuses
  parent_entry_id?: string; // a streak bonus points at the completion that fired it
  created_at: string;
};

export function totalXp(entries: readonly XpLedgerEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.amount, 0);
}

// "XP today": everything dated today -- the same number the level bar adds.
export function xpOnDay(entries: readonly XpLedgerEntry[], day: Day): number {
  return totalXp(entries.filter((entry) => entry.day === day));
}

// The daily ring and the overload state ignore streak and closing bonuses.
export function actionXpOnDay(entries: readonly XpLedgerEntry[], day: Day): number {
  const actions: readonly XpSource[] = ACTION_SOURCES;
  return totalXp(entries.filter((entry) => entry.day === day && actions.includes(entry.source)));
}

export type UndoResult =
  | { ok: false; reason: "not_found" | "not_today" }
  | { ok: true; entries: XpLedgerEntry[]; removed: XpLedgerEntry[] };

// Same day only: removes the completion and the bonuses it fired. Restoring the
// streak is done with the state saved when it was completed.
export function undoEntry(
  entries: readonly XpLedgerEntry[],
  entryId: string,
  today: Day,
): UndoResult {
  const target = entries.find((entry) => entry.id === entryId);
  if (!target) return { ok: false, reason: "not_found" };
  if (target.day !== today) return { ok: false, reason: "not_today" };
  const goes = (entry: XpLedgerEntry) => entry.id === entryId || entry.parent_entry_id === entryId;
  return {
    ok: true,
    entries: entries.filter((entry) => !goes(entry)),
    removed: entries.filter(goes),
  };
}

// 0 means no ledger entry. An abandoned (archived) goal pays nothing and takes
// nothing away. `completedMissionXp` is the action XP of its completed missions.
export function closingBonus(
  kind: "hito" | "goal",
  completedMissionXp: number,
  outcome: "completed" | "abandoned" = "completed",
): number {
  if (outcome === "abandoned") return 0;
  const rate = kind === "hito" ? HITO_CLOSE_RATE : GOAL_CLOSE_RATE;
  return roundTo(percentOf(completedMissionXp, rate), CLOSE_BONUS_ROUND);
}

// Reopening removes the closing bonus; closing again computes it afresh.
export function withoutClosingBonus(
  entries: readonly XpLedgerEntry[],
  closed: { kind: "hito"; id: string } | { kind: "goal"; id: string },
): XpLedgerEntry[] {
  return entries.filter((entry) =>
    closed.kind === "hito"
      ? !(entry.source === "hito_close" && entry.hito_id === closed.id)
      : !(entry.source === "goal_close" && entry.goal_id === closed.id),
  );
}
