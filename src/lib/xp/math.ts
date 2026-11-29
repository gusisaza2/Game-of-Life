// Nearest multiple of `multiple`; an exact half rounds up.
export function roundTo(value: number, multiple: number): number {
  return Math.floor(value / multiple + 0.5) * multiple;
}

// `rate` of `xp`, computed with whole percentages so that exact halves (30% of
// 75 = 22.5) never drift below the half through floating point.
export function percentOf(xp: number, rate: number): number {
  return (xp * Math.round(rate * 100)) / 100;
}
