// Streaks as stored rows. Misses are judged on read (there is no nightly job):
// before showing a streak, and before adding to it.
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/fetch-all";
import { getDateString } from "@/lib/today";
import { WEEKDAYS } from "@/lib/xp/dates";
import { evaluateHabit } from "@/lib/xp/habit-streak";
import type { HabitFrequency } from "@/lib/xp/habit-streak";
import { evaluateMissionStreak } from "@/lib/xp/mission-streak";
import type { RestCalendar } from "@/lib/xp/rest-days";
import { newStreak } from "@/lib/xp/streak";
import type { StreakState } from "@/lib/xp/streak";

// Every habit is daily until piece 4 brings chosen days and weekly goals.
export const DAILY: HabitFrequency = { mode: "fixed_days", days: WEEKDAYS };

export type StoredStreak = { id: string; state: StreakState; best: number; evaluatedUntil: string };
export type StreakSnapshot = { state: StreakState; best: number };

export const snapshotOf = (streak: StoredStreak): StreakSnapshot => ({
  state: streak.state,
  best: streak.best,
});

type Row = {
  id: string;
  task_id: string | null;
  streak_count: number;
  best: number;
  max_milestone_paid: number;
  xp_since_last_paid: number;
  misses_in_row: number;
  evaluated_until: string;
};

const COLUMNS =
  "id, task_id, streak_count, best, max_milestone_paid, xp_since_last_paid, misses_in_row, evaluated_until";

const fromRow = (row: Row): StoredStreak => ({
  id: row.id,
  best: row.best,
  evaluatedUntil: row.evaluated_until,
  state: {
    count: row.streak_count,
    maxMilestonePaid: row.max_milestone_paid,
    xpSinceLastPaid: row.xp_since_last_paid,
    missesInRow: row.misses_in_row,
  },
});

const toColumns = (state: StreakState, best: number) => ({
  streak_count: state.count,
  best,
  max_milestone_paid: state.maxMilestonePaid,
  xp_since_last_paid: state.xpSinceLastPaid,
  misses_in_row: state.missesInRow,
});

export async function saveStreak(id: string, state: StreakState, best: number): Promise<void> {
  const supabase = await createClient();
  await supabase.from("xp_streaks").update(toColumns(state, best)).eq("id", id);
}

// `taskId` null is the mission streak.
export async function restoreStreak(
  playerId: string,
  taskId: string | null,
  snapshot: StreakSnapshot,
): Promise<void> {
  const supabase = await createClient();
  const query = supabase
    .from("xp_streaks")
    .update(toColumns(snapshot.state, snapshot.best))
    .eq("player_id", playerId);
  await (taskId ? query.eq("task_id", taskId) : query.is("task_id", null));
}

async function findRow(playerId: string, taskId: string | null): Promise<Row | null> {
  const supabase = await createClient();
  const query = supabase.from("xp_streaks").select(COLUMNS).eq("player_id", playerId);
  const { data } = await (taskId ? query.eq("task_id", taskId) : query.is("task_id", null)).maybeSingle();
  return data as Row | null;
}

// A streak begins the first time something counts toward it.
async function createRow(playerId: string, taskId: string | null, today: string): Promise<StoredStreak> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("xp_streaks")
    .insert({ player_id: playerId, task_id: taskId, ...toColumns(newStreak(), 0), evaluated_until: today })
    .select(COLUMNS)
    .single();
  if (data) return fromRow(data as Row);
  // Another request created it first.
  const existing = await findRow(playerId, taskId);
  if (!existing) throw new Error("Could not create the streak.");
  return fromRow(existing);
}

// Saves a judged state, unless someone else already moved this row forward.
async function saveEvaluation(streak: StoredStreak, state: StreakState, today: string): Promise<StoredStreak> {
  const supabase = await createClient();
  await supabase
    .from("xp_streaks")
    .update({ ...toColumns(state, streak.best), evaluated_until: today })
    .eq("id", streak.id)
    .eq("evaluated_until", streak.evaluatedUntil);
  return { ...streak, state, evaluatedUntil: today };
}

type HabitRef = { id: string; created_at: string; activated_at: string };

async function judgeHabit(
  streak: StoredStreak,
  habit: HabitRef,
  today: string,
  calendar: RestCalendar,
): Promise<StoredStreak> {
  if (streak.evaluatedUntil >= today) return streak;
  const createdDay = getDateString(new Date(habit.created_at));
  // Time spent switched off is never held against it.
  const activatedDay = getDateString(new Date(habit.activated_at));
  const from = activatedDay > streak.evaluatedUntil ? activatedDay : streak.evaluatedUntil;
  const supabase = await createClient();
  const logs = await fetchAllRows<{ completed_date: string }>((start, end) =>
    supabase
      .from("task_logs")
      .select("completed_date")
      .eq("task_id", habit.id)
      .gte("completed_date", from)
      .order("completed_date")
      .order("id")
      .range(start, end),
  );
  const state = evaluateHabit(
    streak.state,
    {
      frequencies: [{ effectiveFrom: createdDay, value: DAILY }],
      createdDay,
      completedDays: new Set(logs.map((log) => log.completed_date)),
      calendar,
    },
    from,
    today,
  );
  return saveEvaluation(streak, state, today);
}

export async function habitStreakAsOf(
  playerId: string,
  habit: HabitRef,
  today: string,
  calendar: RestCalendar,
): Promise<StoredStreak> {
  const row = await findRow(playerId, habit.id);
  return row ? judgeHabit(fromRow(row), habit, today, calendar) : createRow(playerId, habit.id, today);
}

async function judgeMission(
  playerId: string,
  streak: StoredStreak,
  today: string,
  calendar: RestCalendar,
): Promise<StoredStreak> {
  if (streak.evaluatedUntil >= today) return streak;
  const from = streak.evaluatedUntil;
  const supabase = await createClient();
  const [entries, { data: goals }] = await Promise.all([
    fetchAllRows<{ day: string }>((start, end) =>
      supabase
        .from("xp_ledger")
        .select("day")
        .eq("player_id", playerId)
        .eq("source", "mission")
        .gte("day", from)
        .order("day")
        .order("id")
        .range(start, end),
    ),
    supabase.from("goals").select("created_at, status, closed_on").eq("player_id", playerId),
  ]);
  const spans = (goals ?? []).map((goal) => ({
    from: getDateString(new Date(goal.created_at)),
    open: goal.status === "active",
    closedOn: goal.closed_on as string | null,
  }));
  const state = evaluateMissionStreak(
    streak.state,
    {
      missionDays: new Set(entries.map((entry) => entry.day)),
      calendar,
      hasActiveGoalsOn: (day) =>
        spans.some((goal) => goal.from <= day && (goal.open || (goal.closedOn !== null && goal.closedOn > day))),
    },
    from,
    today,
  );
  return saveEvaluation(streak, state, today);
}

export async function missionStreakAsOf(
  playerId: string,
  today: string,
  calendar: RestCalendar,
): Promise<StoredStreak> {
  const row = await findRow(playerId, null);
  return row ? judgeMission(playerId, fromRow(row), today, calendar) : createRow(playerId, null, today);
}

// Every streak, judged up to today, for showing on screen. Habits with no row
// yet have nothing to lose and are simply at zero.
export async function refreshStreaks(
  playerId: string,
  today: string,
  restCalendar: PromiseLike<RestCalendar>,
): Promise<{ mission: StoredStreak | null; habits: Map<string, StoredStreak> }> {
  const supabase = await createClient();
  const [calendar, { data: rows }, { data: habits }] = await Promise.all([
    restCalendar,
    supabase.from("xp_streaks").select(COLUMNS).eq("player_id", playerId),
    supabase
      .from("tasks")
      .select("id, created_at, activated_at, is_active")
      .eq("player_id", playerId)
      .eq("tier", "habit"),
  ]);
  const habitById = new Map((habits ?? []).map((habit) => [habit.id as string, habit]));
  let mission: StoredStreak | null = null;
  const byHabit = new Map<string, StoredStreak>();
  await Promise.all(
    ((rows ?? []) as Row[]).map(async (row) => {
      if (row.task_id === null) {
        mission = await judgeMission(playerId, fromRow(row), today, calendar);
        return;
      }
      const habit = habitById.get(row.task_id);
      if (!habit) return;
      const streak = fromRow(row);
      // A switched-off habit keeps its streak as it was.
      byHabit.set(row.task_id, habit.is_active ? await judgeHabit(streak, habit, today, calendar) : streak);
    }),
  );
  return { mission, habits: byHabit };
}
