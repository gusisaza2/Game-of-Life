import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/fetch-all";

// The level bar's total: every entry, paged because the ledger only grows.
export async function getTotalXp(playerId: string): Promise<number> {
  const supabase = await createClient();
  const rows = await fetchAllRows<{ amount: number }>((from, to) =>
    supabase
      .from("xp_ledger")
      .select("amount")
      .eq("player_id", playerId)
      .order("day")
      .order("id")
      .range(from, to),
  );
  return rows.reduce((sum, row) => sum + row.amount, 0);
}

export type TodayEntry = {
  source: string;
  amount: number;
  area_id: string | null;
  task_id: string | null;
  event_id: string | null;
};

export async function getEntriesOn(playerId: string, day: string): Promise<TodayEntry[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("xp_ledger")
    .select("source, amount, area_id, task_id, event_id")
    .eq("player_id", playerId)
    .eq("day", day);
  return data ?? [];
}
