// The player's port days and storm days, as stored.
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/fetch-all";
import type { Day, Versioned, Weekday } from "@/lib/xp/dates";
import type { RestCalendar } from "@/lib/xp/rest-days";

export type PortHistory = Versioned<readonly Weekday[]>[];

export async function getPortHistory(playerId: string): Promise<PortHistory> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("port_day_settings")
    .select("effective_from, days")
    .eq("player_id", playerId)
    .order("effective_from");
  return (data ?? []).map((row) => ({
    effectiveFrom: row.effective_from as Day,
    value: row.days as Weekday[],
  }));
}

async function getStormDays(playerId: string): Promise<Set<Day>> {
  const supabase = await createClient();
  const rows = await fetchAllRows<{ day: Day }>((from, to) =>
    supabase.from("storm_days").select("day").eq("player_id", playerId).order("day").range(from, to),
  );
  return new Set(rows.map((row) => row.day));
}

// Everything the streak rules need to know about rest.
export async function getRestCalendar(playerId: string): Promise<RestCalendar> {
  const [portDays, stormDays] = await Promise.all([getPortHistory(playerId), getStormDays(playerId)]);
  return { portDays, stormDays };
}
