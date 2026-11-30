import type { XpResult } from "@/lib/progress/completion";

// What came on top of an action's own XP: a streak step and/or a new level.
export function XpNotices({
  result,
  color,
  className = "px-4",
}: {
  result: XpResult | null;
  color: string;
  className?: string;
}) {
  if (!result) return null;
  const { streakBonus, levelUp } = result;
  return (
    <>
      {streakBonus && (
        <p className={`xp-flash text-xs font-medium ${className}`} style={{ color }}>
          🔥 {streakBonus.kind === "mission" ? "Progress streak" : "Streak"}: {streakBonus.milestone} days! +
          {streakBonus.amount} XP
        </p>
      )}
      {levelUp !== null && (
        <p className={`xp-flash text-xs font-semibold ${className}`} style={{ color: "var(--accent-effort)" }}>
          Level {levelUp}!
        </p>
      )}
    </>
  );
}
