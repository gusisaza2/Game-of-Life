// Paying and taking back XP: the database side of the rules in src/lib/xp.
import { createClient } from "@/lib/supabase/server";
import { getDateString } from "@/lib/today";
import { actionXp, isPlanned } from "@/lib/xp/action-xp";
import type { Difficulty } from "@/lib/xp/action-xp";
import { completeHabit } from "@/lib/xp/habit-streak";
import { nextPlayerLevel } from "@/lib/xp/levels";
import { completeMission, replayMissionDay } from "@/lib/xp/mission-streak";
import type { MilestoneBonus } from "@/lib/xp/streak";
import type { DayKind } from "@/lib/xp/rest-days";
import { getTotalXp } from "@/lib/progress/ledger-db";
import {
  DAILY,
  habitStreakAsOf,
  missionStreakAsOf,
  restoreStreak,
  saveStreak,
  snapshotOf,
  type StreakSnapshot,
} from "@/lib/progress/streak-db";

export type XpResult = {
  xp: number; // what the action itself paid
  streakBonus: { kind: "habit" | "mission"; milestone: number; amount: number } | null;
  levelUp: number | null; // the level just reached, if any
};

export type TaskSource = "mission" | "habit" | "chore";

export function sourceForTier(tier: string): TaskSource {
  if (tier === "habit") return "habit";
  return tier === "chore" ? "chore" : "mission";
}

// What completing this task on `day` pays.
export function taskXp(
  task: { tier: string; difficulty: string | null; created_at: string; reactivated_on: string | null },
  day: string,
): number {
  const planned = isPlanned(
    { createdDay: getDateString(new Date(task.created_at)), reactivatedDay: task.reactivated_on },
    day,
  );
  const source = sourceForTier(task.tier);
  if (source === "habit") return actionXp({ type: "habit" });
  if (source === "chore") return actionXp({ type: "chore", planned });
  return actionXp({ type: "mission", difficulty: (task.difficulty ?? "normal") as Difficulty, planned });
}

// The stored level only ever goes up.
async function raiseLevel(playerId: string): Promise<number | null> {
  const supabase = await createClient();
  const [{ data: player }, total] = await Promise.all([
    supabase.from("players").select("xp_level").eq("id", playerId).single(),
    getTotalXp(playerId),
  ]);
  if (!player) return null;
  const level = nextPlayerLevel(player.xp_level, total);
  if (level === player.xp_level) return null;
  await supabase.from("players").update({ xp_level: level }).eq("id", playerId);
  return level;
}

async function insertBonus(entry: {
  playerId: string;
  kind: "habit" | "mission";
  day: string;
  habitId: string | null;
  bonus: MilestoneBonus;
  parentId: string;
}) {
  const supabase = await createClient();
  await supabase.from("xp_ledger").insert({
    player_id: entry.playerId,
    source: entry.kind === "habit" ? "habit_streak" : "mission_streak",
    amount: entry.bonus.amount,
    day: entry.day,
    habit_id: entry.habitId,
    milestone: entry.bonus.milestone,
    parent_entry_id: entry.parentId,
  });
}

// Returns null when there is nothing to pay (already done, or done for good).
export async function completeTask(
  playerId: string,
  taskId: string,
  today: string,
): Promise<XpResult | null> {
  const supabase = await createClient();
  const [{ data: task }, { data: logged }] = await Promise.all([
    supabase
      .from("tasks")
      .select("id, tier, area_id, difficulty, created_at, reactivated_on, activated_at, due_date, done_date")
      .eq("id", taskId)
      .single(),
    supabase.from("task_logs").select("id").eq("task_id", taskId).eq("completed_date", today).limit(1),
  ]);
  if (!task || (logged && logged.length > 0)) return null;
  if (task.done_date && task.done_date < today) return null;

  const source = sourceForTier(task.tier);
  const xp = taskXp(task, today);
  const dayKind: DayKind = "normal"; // port and storm days arrive in piece 3

  // Older misses land first, so the streak is up to date before adding to it.
  const streak =
    source === "habit"
      ? await habitStreakAsOf(playerId, task, today)
      : source === "mission"
        ? await missionStreakAsOf(playerId, today)
        : null;

  // The ledger goes first: its unique index is what stops a double payment
  // (two devices, a double click).
  const { data: entry, error } = await supabase
    .from("xp_ledger")
    .insert({
      player_id: playerId,
      source,
      amount: xp,
      day: today,
      area_id: task.area_id,
      task_id: taskId,
      habit_id: source === "habit" ? taskId : null,
      day_kind: dayKind,
      streak_before: streak ? snapshotOf(streak) : null,
    })
    .select("id")
    .single();
  if (error || !entry) return null;

  let streakBonus: XpResult["streakBonus"] = null;
  if (streak) {
    let step;
    if (source === "habit") {
      step = completeHabit(streak.state, {
        frequency: DAILY,
        createdDay: getDateString(new Date(task.created_at)),
        day: today,
        xp,
        kind: dayKind,
        completedDaysBefore: [],
      });
    } else {
      const { data: earlier } = await supabase
        .from("xp_ledger")
        .select("id")
        .eq("player_id", playerId)
        .eq("source", "mission")
        .eq("day", today)
        .eq("day_kind", "normal")
        .neq("id", entry.id)
        .limit(1);
      step = completeMission(streak.state, {
        xp,
        kind: dayKind,
        dayAlreadyCounted: (earlier?.length ?? 0) > 0,
      });
    }
    await saveStreak(streak.id, step.state, Math.max(streak.best, step.state.count));
    if (step.bonus) {
      const kind = source === "habit" ? "habit" : "mission";
      await insertBonus({
        playerId,
        kind,
        day: today,
        habitId: kind === "habit" ? taskId : null,
        bonus: step.bonus,
        parentId: entry.id,
      });
      streakBonus = { kind, ...step.bonus };
    }
  }

  await supabase.from("task_logs").insert({
    task_id: taskId,
    player_id: playerId,
    completed_date: today,
    xp_awarded: xp,
    xp_type: "growth",
  });
  // A task with a deadline is finished for good.
  if (task.due_date) {
    await supabase.from("tasks").update({ done_date: today }).eq("id", taskId);
  }

  return { xp, streakBonus, levelUp: await raiseLevel(playerId) };
}

// Same day only. Takes back the XP and any bonus it fired, and puts the streak
// back; the level stays.
export async function undoTask(playerId: string, taskId: string, today: string): Promise<void> {
  const supabase = await createClient();
  const { data: entry } = await supabase
    .from("xp_ledger")
    .select("id, source, streak_before")
    .eq("task_id", taskId)
    .eq("day", today)
    .in("source", ["mission", "habit", "chore"])
    .maybeSingle();

  if (entry?.source === "habit" && entry.streak_before) {
    await restoreStreak(playerId, taskId, entry.streak_before as StreakSnapshot);
  }

  if (entry?.source === "mission") {
    await undoMission(playerId, entry.id, today);
  } else if (entry) {
    // Its bonus, if any, is deleted with it.
    await supabase.from("xp_ledger").delete().eq("id", entry.id);
  }

  await supabase.from("task_logs").delete().eq("task_id", taskId).eq("completed_date", today);
  await supabase.from("tasks").update({ done_date: null }).eq("id", taskId).eq("done_date", today);
}

// Other missions of the day may still count it, and may now be the one that
// pays: rebuild the day without this one.
async function undoMission(playerId: string, entryId: string, today: string) {
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("xp_ledger")
    .select("id, amount, day_kind, streak_before")
    .eq("player_id", playerId)
    .eq("source", "mission")
    .eq("day", today)
    .order("created_at")
    .order("id");
  const day = rows ?? [];
  const before = day[0]?.streak_before as StreakSnapshot | undefined;

  await supabase
    .from("xp_ledger")
    .delete()
    .eq("source", "mission_streak")
    .in(
      "parent_entry_id",
      day.map((row) => row.id),
    );
  await supabase.from("xp_ledger").delete().eq("id", entryId);
  if (!before) return;

  const remaining = day.filter((row) => row.id !== entryId);
  const replay = replayMissionDay(
    before.state,
    remaining.map((row) => ({
      id: row.id as string,
      xp: row.amount as number,
      kind: (row.day_kind ?? "normal") as DayKind,
    })),
  );
  for (const { completion, bonus } of replay.bonuses) {
    await insertBonus({
      playerId,
      kind: "mission",
      day: today,
      habitId: null,
      bonus,
      parentId: completion.id,
    });
  }
  // Whoever is first now carries the state the day started with.
  if (remaining[0]) {
    await supabase.from("xp_ledger").update({ streak_before: before }).eq("id", remaining[0].id);
  }
  await restoreStreak(playerId, null, {
    state: replay.state,
    best: Math.max(before.best, replay.state.count),
  });
}

// An event marked "happened".
export async function awardEvent(
  playerId: string,
  event: { id: string; area_id: string },
  today: string,
): Promise<XpResult | null> {
  const supabase = await createClient();
  const xp = actionXp({ type: "event" });
  const { error } = await supabase.from("xp_ledger").insert({
    player_id: playerId,
    source: "event",
    amount: xp,
    day: today,
    area_id: event.area_id,
    event_id: event.id,
  });
  if (error) return null;
  return { xp, streakBonus: null, levelUp: await raiseLevel(playerId) };
}

export async function undoEventXp(eventId: string, today: string): Promise<void> {
  const supabase = await createClient();
  await supabase.from("xp_ledger").delete().eq("source", "event").eq("event_id", eventId).eq("day", today);
}
