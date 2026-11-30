"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { completeTask, undoTask, type XpResult } from "@/lib/progress/completion";
import { getTodayDateString } from "@/lib/today";
import type { AvatarConfig } from "@/lib/avatar";

export async function updateAvatar(playerId: string, config: AvatarConfig): Promise<void> {
  const supabase = await createClient();
  await supabase
    .from("players")
    .update({
      avatar_gender: config.gender,
      avatar_skin_tone: config.skinTone,
      avatar_hair_style: config.hairStyle,
      avatar_hair_color: config.hairColor,
      avatar_eye_color: config.eyeColor,
    })
    .eq("id", playerId);
  revalidatePath("/");
}

// Every page that lists tasks and their completion.
function revalidateTaskViews() {
  for (const path of ["/", "/missions", "/chores"]) revalidatePath(path);
}

// Checks a task off, or undoes it. Only ever for today: a page left open since
// yesterday changes nothing and simply refreshes.
export async function toggleTaskCompletion(
  taskId: string,
  playerId: string,
  date: string,
  isCurrentlyCompleted: boolean,
): Promise<XpResult | null> {
  const today = getTodayDateString();
  let result: XpResult | null = null;
  if (date === today) {
    if (isCurrentlyCompleted) await undoTask(playerId, taskId, today);
    else result = await completeTask(playerId, taskId, today);
  }
  revalidateTaskViews();
  return result;
}
