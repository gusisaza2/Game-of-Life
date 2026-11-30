"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { awardEvent, undoEventXp, type XpResult } from "@/lib/progress/completion";
import { getNowTimeString, getTodayDateString } from "@/lib/today";
import { hasStarted } from "@/lib/events";
import { isValidDateString } from "@/lib/deadline";

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function refresh() {
  revalidatePath("/");
  revalidatePath("/manage");
}

type EventFields = {
  areaId: string;
  milestoneId: string | null;
  title: string;
  eventDate: string;
  startTime: string;
  endTime: string;
  location: string | null;
};

// Returns null when anything required is missing or malformed.
function readEventFields(formData: FormData): EventFields | null {
  const title = String(formData.get("title") ?? "").trim();
  const areaId = String(formData.get("areaId") ?? "");
  const eventDate = String(formData.get("eventDate") ?? "");
  const startTime = String(formData.get("startTime") ?? "");
  const endTime = String(formData.get("endTime") ?? "");
  const milestoneId = String(formData.get("milestoneId") ?? "") || null;
  const location = String(formData.get("location") ?? "").trim() || null;

  if (!title || !areaId) return null;
  if (!isValidDateString(eventDate)) return null;
  if (!TIME_PATTERN.test(startTime) || !TIME_PATTERN.test(endTime)) return null;
  return { areaId, milestoneId, title, eventDate, startTime, endTime, location };
}

export async function createEvent(formData: FormData): Promise<{ id: string } | null> {
  const playerId = String(formData.get("playerId"));
  const fields = readEventFields(formData);
  // A new event can't be scheduled in the past (logging one that already
  // happened isn't what this is for).
  if (!fields || fields.eventDate < getTodayDateString()) return null;

  const supabase = await createClient();
  const { data } = await supabase
    .from("events")
    .insert({
      player_id: playerId,
      area_id: fields.areaId,
      milestone_id: fields.milestoneId,
      title: fields.title,
      event_date: fields.eventDate,
      start_time: fields.startTime,
      end_time: fields.endTime,
      location: fields.location,
    })
    .select("id")
    .single();

  refresh();
  return data ? { id: data.id } : null;
}

export async function updateEvent(formData: FormData) {
  const eventId = String(formData.get("eventId"));
  const fields = readEventFields(formData);
  if (!fields) return;

  const supabase = await createClient();
  await supabase
    .from("events")
    .update({
      area_id: fields.areaId,
      milestone_id: fields.milestoneId,
      title: fields.title,
      event_date: fields.eventDate,
      start_time: fields.startTime,
      end_time: fields.endTime,
      location: fields.location,
    })
    .eq("id", eventId);

  refresh();
}

// Permanent. Tasks prepared for it keep existing (their event link just
// clears), and XP it already paid stays earned.
export async function deleteEvent(formData: FormData) {
  const eventId = String(formData.get("eventId"));

  const supabase = await createClient();
  await supabase.from("events").delete().eq("id", eventId);

  refresh();
}

// Marks how an event went: "happened" pays its XP, "missed" and "cancelled"
// pay nothing and carry no penalty. "scheduled" reopens it. A "happened" can
// only be taken back on the day it was marked, like any other XP.
export async function setEventStatus(
  eventId: string,
  playerId: string,
  status: "scheduled" | "happened" | "missed" | "cancelled",
): Promise<XpResult | null> {
  const supabase = await createClient();
  const { data: event } = await supabase
    .from("events")
    .select("id, area_id, status, event_date, start_time, resolved_on")
    .eq("id", eventId)
    .single();
  if (!event || event.status === status) return null;

  const today = getTodayDateString();

  if (event.status === "happened") {
    if (event.resolved_on !== today) return null;
    await undoEventXp(eventId, today);
  }

  if (status !== "happened") {
    await supabase
      .from("events")
      .update({ status, resolved_on: status === "scheduled" ? null : today, xp_awarded: 0 })
      .eq("id", eventId);
    refresh();
    return null;
  }

  // You can't have done it before it started.
  if (!hasStarted(event, today, getNowTimeString())) return null;

  const result = await awardEvent(playerId, event, today);
  if (result) {
    await supabase
      .from("events")
      .update({ status: "happened", resolved_on: today, xp_awarded: result.xp })
      .eq("id", eventId);
  }

  refresh();
  return result;
}
