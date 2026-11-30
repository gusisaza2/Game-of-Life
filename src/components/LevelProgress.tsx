import Link from "next/link";
import { MAX_LEVEL } from "@/lib/xp/constants";
import { levelProgress, stageOf } from "@/lib/xp/levels";
import { graceNoticeActive } from "@/lib/xp/streak";
import type { StreakState } from "@/lib/xp/streak";

// The one bar: XP toward the next level, plus the streak of days with progress.
export function LevelProgress({
  level,
  totalXp,
  missionStreak,
  restDay,
}: {
  level: number;
  totalXp: number;
  missionStreak: StreakState | null;
  restDay: boolean; // nothing is at stake on a port or storm day
}) {
  const progress = levelProgress(level, totalXp);
  const caption =
    progress.kind === "max"
      ? "Max level in this version"
      : progress.kind === "recovering"
        ? `${progress.remaining} XP to get back to Level ${level}'s mark`
        : `${progress.earned} / ${progress.needed} XP · ${progress.remaining} to Level ${level + 1}`;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-medium">
          Level {Math.min(level, MAX_LEVEL)}
          <span className="text-foreground/50"> · {stageOf(level)}</span>
        </p>
        <Link href="/voyage" className="link-hover shrink-0 text-xs text-foreground/45">
          Voyage →
        </Link>
      </div>
      <div className="h-2 w-full rounded-full bg-foreground/10">
        <div
          className="h-full rounded-full transition-[width] duration-500 ease-out"
          style={{ width: `${progress.fill * 100}%`, backgroundColor: "var(--accent-effort)" }}
        />
      </div>
      <p className="text-xs tabular-nums text-foreground/45">{caption}</p>
      {missionStreak && missionStreak.count > 0 && (
        <p className="text-xs text-foreground/55">
          Progress streak: {missionStreak.count} {missionStreak.count === 1 ? "day" : "days"} with a Misión
        </p>
      )}
      {!restDay && missionStreak && graceNoticeActive(missionStreak) && (
        <p className="text-xs font-medium" style={{ color: "var(--accent-effort)" }}>
          Tu racha de avance de {missionStreak.count} días te espera: una misión pequeña basta.
        </p>
      )}
    </div>
  );
}
