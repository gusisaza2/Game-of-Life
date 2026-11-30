import { createClient } from "@/lib/supabase/server";
import { shiftDate } from "@/lib/deadline";
import { RESCHEDULE_HORIZON_DAYS, type DayLoad } from "@/lib/reschedule";
import { durationMinutes } from "@/lib/time-blocks";

// What's already on each day from `startDate` for `horizonDays` more days:
// events and blocks that stay put (minus the blocks being moved). Gives the
// reschedule logic its "busy" view of every day.
export async function loadDays(
  playerId: string,
  startDate: string,
  excludeIds: string[],
  horizonDays = RESCHEDULE_HORIZON_DAYS,
): Promise<(date: string) => DayLoad> {
  const supabase = await createClient();
  const endDate = shiftDate(startDate, horizonDays);
  const [{ data: events }, { data: blocks }] = await Promise.all([
    supabase
      .from("events")
      .select("event_date, start_time, end_time")
      .eq("player_id", playerId)
      .in("status", ["scheduled", "happened"])
      .gte("event_date", startDate)
      .lte("event_date", endDate),
    supabase
      .from("time_blocks")
      .select("id, block_date, start_time, end_time")
      .eq("player_id", playerId)
      .in("status", ["planned", "done"])
      .gte("block_date", startDate)
      .lte("block_date", endDate),
  ]);

  const byDate = new Map<string, DayLoad>();
  const day = (date: string) => {
    const existing = byDate.get(date);
    if (existing) return existing;
    const created: DayLoad = { busy: [], plannedMinutes: 0 };
    byDate.set(date, created);
    return created;
  };
  for (const e of events ?? []) {
    day(e.event_date).busy.push({ start: e.start_time, end: e.end_time });
  }
  for (const b of blocks ?? []) {
    if (excludeIds.includes(b.id)) continue;
    const load = day(b.block_date);
    load.busy.push({ start: b.start_time, end: b.end_time });
    load.plannedMinutes += durationMinutes(b.start_time, b.end_time);
  }
  return (date) => byDate.get(date) ?? { busy: [], plannedMinutes: 0 };
}
