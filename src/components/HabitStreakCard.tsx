"use client";

import { HabitStreakRing } from "./HabitStreakRing";
import { XpNotices } from "./XpNotices";
import { areaColor } from "@/lib/area-colors";
import { useTaskCompletion } from "@/lib/use-task-completion";
import { FORGED_HABIT_MILESTONE, STREAK_MILESTONES } from "@/lib/xp/constants";
import { previousMilestone } from "@/lib/xp/streak";

// The streak ring *is* the completion control — no separate checkbox row.
// Clicking anywhere on the card toggles today's completion for this Habit,
// same server action and instant-feedback flash the plain checklist rows
// use, just laid out around the ring instead of a checkbox.
export function HabitStreakCard({
  taskId,
  title,
  areaName,
  streak,
  best,
  missedLast,
  optional,
  completed,
  playerId,
  today,
  monthlyCompleted,
  monthlyDaysActive,
}: {
  taskId: string;
  title: string;
  areaName: string | undefined;
  streak: number;
  best: number;
  // The last day judged was missed: one more drops the streak.
  missedLast: boolean;
  // A port or storm day: nothing is expected, and nothing can drop.
  optional: boolean;
  completed: boolean;
  playerId: string;
  today: string;
  monthlyCompleted: number;
  monthlyDaysActive: number;
}) {
  const color = areaColor(areaName).accent;
  const next = STREAK_MILESTONES.find((milestone) => milestone > streak);
  const {
    isPending,
    flash,
    toggle,
    completed: displayCompleted,
  } = useTaskCompletion(taskId, playerId, today, completed);

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={toggle}
        disabled={isPending}
        aria-pressed={displayCompleted}
        aria-label={displayCompleted ? `Mark ${title} incomplete` : `Mark ${title} complete`}
        style={{ color }}
        className={`flex w-full items-center gap-3 rounded-xl border border-foreground/20 bg-surface p-3 text-left transition-colors hover:bg-surface-hover disabled:opacity-70 ${
          optional ? "border-dashed" : ""
        }`}
      >
        <div className="relative shrink-0">
          <HabitStreakRing streak={streak} goal={next ?? streak} color={color} />
          {displayCompleted && (
            <span
              aria-hidden
              className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold text-white"
              style={{ backgroundColor: color }}
            >
              ✓
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span
            className={`text-sm font-medium ${displayCompleted ? "text-foreground/40 line-through" : "text-foreground"}`}
          >
            {title}
          </span>
          <span className="text-xs text-foreground/50">
            {streak === 1 ? "1 day" : `${streak} days`} in a row
            {streak >= FORGED_HABIT_MILESTONE && " · Hábito forjado 🔥"}
            {best > streak && ` · best ${best}`}
          </span>
          {/* Stays visible (and non-zero) even when the streak just dropped —
              a missed day shouldn't feel like the whole month reset too. */}
          <span className="text-xs text-foreground/40">
            {monthlyCompleted}/{monthlyDaysActive} this month
          </span>
          {next && <span className="text-xs text-foreground/40">next step: {next} days</span>}
          {optional && !displayCompleted && (
            <span className="text-xs text-foreground/55">Optional today</span>
          )}
          {!optional && missedLast && !displayCompleted && (
            <span className="text-xs font-medium" style={{ color: "var(--accent-effort)" }}>
              Missed your last day. Miss today and it drops to {previousMilestone(streak)}.
            </span>
          )}
        </div>
        {flash && (
          <span className="xp-flash ml-auto shrink-0 text-xs font-semibold tabular-nums">+{flash.xp} XP</span>
        )}
      </button>
      <XpNotices result={flash} color={color} />
    </div>
  );
}
