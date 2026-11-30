// One area ring: XP earned out of XP planned for that area today. With nothing
// planned it is drawn dashed and grey -- never full. No number in the center
// -- unlike HabitStreakRing, this reuses AreaIcon.tsx, so the two "ring"
// metaphors never look interchangeable even on the same screen.

import { AreaIcon } from "@/components/AreaIcon";
import { DEFAULT_AREA_COLOR } from "@/lib/area-colors";

export function GrowthRing({
  areaName,
  fill,
  color,
  size = 48,
  strokeWidth = 6,
}: {
  areaName: string | undefined;
  fill: number | null; // null: no plan today
  color: string;
  size?: number;
  strokeWidth?: number;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const noPlan = fill === null;
  const pct = Math.min(Math.max(fill ?? 0, 0), 1);
  const offset = circumference * (1 - pct);
  const center = size / 2;
  const tone = noPlan ? DEFAULT_AREA_COLOR.accent : color;

  return (
    <div
      className="relative flex items-center justify-center"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${areaName}: ${noPlan ? "no plan today" : `${Math.round(pct * 100)}% of today's plan`}`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0">
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={tone}
          strokeOpacity={noPlan ? 0.45 : 0.15}
          strokeWidth={noPlan ? 2 : strokeWidth}
          strokeDasharray={noPlan ? "3 6" : undefined}
        />
        {!noPlan && pct > 0 && (
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            transform={`rotate(-90 ${center} ${center})`}
            style={{ transition: "stroke-dashoffset 400ms ease-out" }}
          />
        )}
      </svg>
      <span style={{ color: tone, opacity: noPlan ? 0.6 : 1 }} className="h-[38%] w-[38%]">
        <AreaIcon areaName={areaName} className="h-full w-full" />
      </span>
    </div>
  );
}
