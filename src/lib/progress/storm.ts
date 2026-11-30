// Storm days (section 6.2): marking one moves the coming deadlines by a day,
// and unmarking it puts back what it moved and nothing else. What it moved is
// written on the storm's row before anything is touched, and every change is
// conditional on the thing still being where it was left.
import { createClient } from "@/lib/supabase/server";
import { loadDays } from "@/lib/day-load";
import { shiftDate } from "@/lib/deadline";
import { proposeMoves, type Placement } from "@/lib/reschedule";
import { getNowTimeString } from "@/lib/today";
import { STORM_SHIFT_DAYS } from "@/lib/xp/constants";
import { isPortDay, stormShifts, type DeadlineShift } from "@/lib/xp/rest-days";
import { recountStormCompletions, type Recount } from "@/lib/progress/completion";
import { getPortHistory } from "@/lib/progress/rest-db";

export type BlockMove = { blockId: string; from: Placement; to: Placement };

export type StormPrep = {
  taskId: string;
  title: string;
  eventTitle: string;
  eventDay: string;
  from: string;
  to: string;
};

export type StormBlock = {
  blockId: string;
  title: string;
  from: Placement;
  to: Placement | null; // null: no room in the coming week
};

export type StormResult = {
  moved: number; // deadlines moved right away
  prep: StormPrep[]; // waiting for the player's call
  blocks: StormBlock[]; // today's work blocks, also waiting
};

type Supabase = Awaited<ReturnType<typeof createClient>>;

// Open, active Missions and Chores due in the days a storm reaches.
async function comingTasks(supabase: Supabase, playerId: string, today: string) {
  const { data } = await supabase
    .from("tasks")
    .select("id, title, tier, due_date, event_id")
    .eq("player_id", playerId)
    .eq("is_active", true)
    .neq("tier", "habit")
    .is("done_date", null)
    .gte("due_date", today)
    .lte("due_date", shiftDate(today, STORM_SHIFT_DAYS - 1))
    .order("due_date")
    .order("title");
  return (data ?? []) as {
    id: string;
    title: string;
    tier: string;
    due_date: string;
    event_id: string | null;
  }[];
}

// Moves each deadline only if it is still where the storm expects it.
async function applyShifts(supabase: Supabase, shifts: DeadlineShift[]) {
  await Promise.all(
    shifts.map((shift) =>
      supabase.from("tasks").update({ due_date: shift.to }).eq("id", shift.id).eq("due_date", shift.from),
    ),
  );
}

// Today's blocks still waiting, each with the next free slot on a later day
// that isn't a port day.
async function pendingBlocks(supabase: Supabase, playerId: string, today: string) {
  const { data } = await supabase
    .from("time_blocks")
    .select("id, start_time, end_time, tasks(title)")
    .eq("player_id", playerId)
    .eq("block_date", today)
    .eq("status", "planned")
    .order("start_time");
  // Many-to-one embeds come back as objects; supabase-js infers arrays.
  return ((data ?? []) as unknown as {
    id: string;
    start_time: string;
    end_time: string;
    tasks: { title: string } | null;
  }[]).map((block) => ({
    id: block.id,
    title: block.tasks?.title ?? "Task",
    date: today,
    start: block.start_time,
    end: block.end_time,
  }));
}

// Null when today already is a storm day (or it couldn't be saved).
export async function markStorm(playerId: string, today: string): Promise<StormResult | null> {
  const supabase = await createClient();
  const tasks = await comingTasks(supabase, playerId, today);
  const eventIds = [...new Set(tasks.flatMap((task) => (task.event_id ? [task.event_id] : [])))];
  const { data: eventRows } = eventIds.length
    ? await supabase
        .from("events")
        .select("id, title, event_date")
        .in("id", eventIds)
        .eq("status", "scheduled")
    : { data: [] };
  const eventById = new Map((eventRows ?? []).map((event) => [event.id as string, event]));

  const plan = stormShifts(
    tasks.map((task) => ({
      id: task.id,
      type: task.tier === "chore" ? "chore" : "mission",
      dueDate: task.due_date,
      completed: false,
      eventDay: task.event_id ? eventById.get(task.event_id)?.event_date : null,
    })),
    today,
  );

  // One storm per day: the unique index turns a second request away.
  const { error } = await supabase
    .from("storm_days")
    .insert({ player_id: playerId, day: today, shifts: plan.shifts });
  if (error) return null;
  await applyShifts(supabase, plan.shifts);

  const blocks = await pendingBlocks(supabase, playerId, today);
  const [loadFor, portDays] = await Promise.all([
    loadDays(playerId, today, blocks.map((block) => block.id)),
    getPortHistory(playerId),
  ]);
  const calendar = { portDays, stormDays: new Set<string>() };
  const moves = proposeMoves({
    blocks,
    windowEnd: "00:00",
    today,
    now: getNowTimeString(),
    loadFor,
    skipDay: (date) => date === today || isPortDay(date, calendar),
  });

  const taskById = new Map(tasks.map((task) => [task.id, task]));
  return {
    moved: plan.shifts.length,
    prep: plan.atCap.flatMap((shift) => {
      const task = taskById.get(shift.id);
      const event = task?.event_id ? eventById.get(task.event_id) : undefined;
      if (!task || !event) return [];
      return [
        {
          taskId: task.id,
          title: task.title,
          eventTitle: event.title as string,
          eventDay: event.event_date as string,
          from: shift.from,
          to: shift.to,
        },
      ];
    }),
    blocks: moves.map((move) => ({ blockId: move.id, title: move.title, from: move.from, to: move.to })),
  };
}

type StormRow = { id: string; shifts: DeadlineShift[]; block_moves: BlockMove[] };

async function stormOn(supabase: Supabase, playerId: string, day: string): Promise<StormRow | null> {
  const { data } = await supabase
    .from("storm_days")
    .select("id, shifts, block_moves")
    .eq("player_id", playerId)
    .eq("day", day)
    .maybeSingle();
  return data as StormRow | null;
}

// The player's answers: which preparations and which blocks to move after all.
export async function applyStormChoices(
  playerId: string,
  today: string,
  choices: { prepTaskIds: string[]; blocks: { blockId: string; to: Placement }[] },
): Promise<void> {
  const supabase = await createClient();
  const storm = await stormOn(supabase, playerId, today);
  if (!storm) return;

  const alreadyMoved = new Set(storm.shifts.map((shift) => shift.id));
  const shifts: DeadlineShift[] = (await comingTasks(supabase, playerId, today))
    .filter((task) => choices.prepTaskIds.includes(task.id) && !alreadyMoved.has(task.id))
    .map((task) => ({ id: task.id, from: task.due_date, to: shiftDate(task.due_date, 1) }));

  const waiting = await pendingBlocks(supabase, playerId, today);
  const blockMoves: BlockMove[] = choices.blocks.flatMap(({ blockId, to }) => {
    const block = waiting.find((other) => other.id === blockId);
    if (!block || to.date <= today) return [];
    return [{ blockId, from: { date: block.date, start: block.start, end: block.end }, to }];
  });
  if (shifts.length === 0 && blockMoves.length === 0) return;

  const { error } = await supabase
    .from("storm_days")
    .update({
      shifts: [...storm.shifts, ...shifts],
      block_moves: [...storm.block_moves, ...blockMoves],
    })
    .eq("id", storm.id);
  if (error) return;

  await applyShifts(supabase, shifts);
  await Promise.all(
    blockMoves.map((move) =>
      supabase
        .from("time_blocks")
        .update({
          block_date: move.to.date,
          start_time: move.to.start,
          end_time: move.to.end,
          prompted_at: null,
        })
        .eq("id", move.blockId)
        .eq("block_date", move.from.date)
        .eq("status", "planned"),
    ),
  );
}

// Same day only. Anything the player changed by hand since stays as they left
// it (D16).
export async function unmarkStorm(playerId: string, today: string): Promise<Recount | null> {
  const supabase = await createClient();
  const storm = await stormOn(supabase, playerId, today);
  if (!storm) return null;

  await applyShifts(
    supabase,
    storm.shifts.map((shift) => ({ id: shift.id, from: shift.to, to: shift.from })),
  );
  await Promise.all(
    storm.block_moves.map((move) =>
      supabase
        .from("time_blocks")
        .update({
          block_date: move.from.date,
          start_time: move.from.start,
          end_time: move.from.end,
          prompted_at: null,
        })
        .eq("id", move.blockId)
        .eq("status", "planned")
        .eq("block_date", move.to.date)
        .eq("start_time", move.to.start)
        .eq("end_time", move.to.end),
    ),
  );
  await supabase.from("storm_days").delete().eq("id", storm.id);
  return recountStormCompletions(playerId, today);
}
