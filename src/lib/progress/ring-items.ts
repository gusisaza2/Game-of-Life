// What counts toward each area ring today: the plan as it stands right now,
// and what was actually earned.
import { actionXp } from "@/lib/xp/action-xp";
import { isHabitPlannedOn, isTaskPlannedOn } from "@/lib/xp/rings";
import type { RingItem } from "@/lib/xp/rings";
import type { DayKind } from "@/lib/xp/rest-days";
import { taskXp } from "@/lib/progress/completion";
import { DAILY } from "@/lib/progress/streak-db";
import type { TodayEntry } from "@/lib/progress/ledger-db";

type RingTask = {
  id: string;
  tier: string;
  area_id: string;
  due_date: string | null;
  done_date: string | null;
  difficulty: string | null;
  created_at: string;
  reactivated_on: string | null;
};

type RingEvent = { id: string; area_id: string; event_date: string; status: string };

export function buildRingItems(input: {
  today: string;
  kind: DayKind; // habits are not part of a rest day's plan
  tasks: readonly RingTask[]; // active ones
  blockTaskIds: ReadonlySet<string>; // tasks with a work block dated today, skipped or not
  events: readonly RingEvent[];
  entries: readonly TodayEntry[]; // today's ledger
}): RingItem[] {
  const { today, kind, tasks, blockTaskIds, events, entries } = input;
  const paidByTask = new Map<string, number>();
  const paidByEvent = new Map<string, number>();
  for (const entry of entries) {
    if (entry.source === "event" && entry.event_id) paidByEvent.set(entry.event_id, entry.amount);
    else if (entry.task_id && ["mission", "habit", "chore"].includes(entry.source)) {
      paidByTask.set(entry.task_id, entry.amount);
    }
  }

  const items: RingItem[] = [];
  const plannedTasks = new Set<string>();
  for (const task of tasks) {
    // Finished on an earlier day: no longer part of any day's plan.
    if (task.done_date && task.done_date < today) continue;
    const planned =
      task.tier === "habit"
        ? isHabitPlannedOn(DAILY, today, kind)
        : isTaskPlannedOn(
            { dueDate: task.due_date, blockDays: blockTaskIds.has(task.id) ? [today] : [] },
            today,
          );
    if (!planned) continue;
    plannedTasks.add(task.id);
    items.push({
      areaId: task.area_id,
      planned: true,
      projectedXp: taskXp(task, today),
      earnedXp: paidByTask.get(task.id) ?? null,
    });
  }

  const plannedEvents = new Set<string>();
  for (const event of events) {
    // A cancelled event leaves the plan; one that didn't happen stays unmet.
    if (event.event_date !== today || event.status === "cancelled") continue;
    plannedEvents.add(event.id);
    items.push({
      areaId: event.area_id,
      planned: true,
      projectedXp: actionXp({ type: "event" }),
      earnedXp: paidByEvent.get(event.id) ?? null,
    });
  }

  // Everything else that paid today is extra.
  for (const entry of entries) {
    if (!["mission", "habit", "chore", "event"].includes(entry.source) || !entry.area_id) continue;
    const counted =
      entry.source === "event"
        ? entry.event_id !== null && plannedEvents.has(entry.event_id)
        : entry.task_id !== null && plannedTasks.has(entry.task_id);
    if (!counted) {
      items.push({ areaId: entry.area_id, planned: false, projectedXp: 0, earnedXp: entry.amount });
    }
  }
  return items;
}
