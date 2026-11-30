// The day as a whole: today's action XP out of the expected day for the level.
// Drawn around the Avatar.
export function DailyRing({
  fill,
  size,
  strokeWidth,
  children,
}: {
  fill: number;
  size: number;
  strokeWidth: number;
  children: React.ReactNode;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.min(Math.max(fill, 0), 1);
  const center = size / 2;

  return (
    <span className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0" aria-hidden>
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="var(--accent-primary)"
          strokeOpacity={0.18}
          strokeWidth={strokeWidth}
        />
        {pct > 0 && (
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="var(--accent-primary)"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - pct)}
            transform={`rotate(-90 ${center} ${center})`}
            style={{ transition: "stroke-dashoffset 400ms ease-out" }}
          />
        )}
      </svg>
      {children}
    </span>
  );
}
