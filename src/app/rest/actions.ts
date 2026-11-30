"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { Recount } from "@/lib/progress/completion";
import { getPortHistory } from "@/lib/progress/rest-db";
import { applyStormChoices, markStorm, unmarkStorm, type StormResult } from "@/lib/progress/storm";
import type { Placement } from "@/lib/reschedule";
import { isValidDateString } from "@/lib/deadline";
import { getTodayDateString } from "@/lib/today";
import { WEEKDAYS, type Weekday } from "@/lib/xp/dates";
import { isValidPortDays, portDaysEffectiveFrom } from "@/lib/xp/rest-days";

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

function refresh() {
  for (const path of ["/", "/manage", "/plan", "/agenda", "/missions", "/chores"]) revalidatePath(path);
}

// The first choice counts from today; a change, from the next Monday. Saving
// again before that Monday replaces the pending change.
export async function savePortDays(playerId: string, days: string[]): Promise<boolean> {
  const chosen = WEEKDAYS.filter((day) => days.includes(day));
  if (chosen.length !== days.length || !isValidPortDays(chosen as Weekday[])) return false;

  const history = await getPortHistory(playerId);
  const supabase = await createClient();
  const { error } = await supabase
    .from("port_day_settings")
    .upsert(
      { player_id: playerId, effective_from: portDaysEffectiveFrom(history, getTodayDateString()), days: chosen },
      { onConflict: "player_id,effective_from" },
    );
  refresh();
  return !error;
}

// `day` is what the screen believes today is: a page left open since yesterday
// changes nothing.
export async function markStormDay(playerId: string, day: string): Promise<StormResult | null> {
  const today = getTodayDateString();
  const result = day === today ? await markStorm(playerId, today) : null;
  refresh();
  return result;
}

export async function decideStormDay(
  playerId: string,
  day: string,
  choices: { prepTaskIds: string[]; blocks: { blockId: string; to: Placement }[] },
): Promise<void> {
  const today = getTodayDateString();
  if (day === today) {
    await applyStormChoices(playerId, today, {
      prepTaskIds: choices.prepTaskIds,
      blocks: choices.blocks.filter(
        ({ to }) => isValidDateString(to.date) && TIME_PATTERN.test(to.start) && TIME_PATTERN.test(to.end),
      ),
    });
  }
  refresh();
}

export async function unmarkStormDay(playerId: string, day: string): Promise<Recount | null> {
  const today = getTodayDateString();
  const result = day === today ? await unmarkStorm(playerId, today) : null;
  refresh();
  return result;
}
