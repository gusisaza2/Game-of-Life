"use client";

import { useState, useTransition } from "react";
import { savePortDays } from "@/app/rest/actions";
import { WEEKDAYS, type Weekday } from "@/lib/xp/dates";
import { WEEKDAY_NAMES } from "@/lib/weekday-names";

// One or two weekdays. `note` says when the choice starts to count.
export function PortDayPicker({
  playerId,
  initial,
  note,
}: {
  playerId: string;
  initial: readonly Weekday[];
  note: string;
}) {
  const [days, setDays] = useState<Weekday[]>([...initial]);
  const [failed, setFailed] = useState(false);
  const [isPending, startTransition] = useTransition();
  const unchanged = days.length === initial.length && days.every((day) => initial.includes(day));

  function toggle(day: Weekday) {
    setFailed(false);
    setDays((current) => {
      if (current.includes(day)) return current.filter((other) => other !== day);
      // A third pick replaces the oldest one.
      return [...current, day].slice(-2);
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {WEEKDAYS.map((day) => (
          <button
            key={day}
            type="button"
            aria-pressed={days.includes(day)}
            aria-label={WEEKDAY_NAMES[day]}
            onClick={() => toggle(day)}
            className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
              days.includes(day)
                ? "border-foreground/50 bg-foreground/10 font-medium"
                : "border-foreground/20 text-foreground/60"
            }`}
          >
            {WEEKDAY_NAMES[day].slice(0, 3)}
          </button>
        ))}
      </div>
      <p className="text-xs text-foreground/45">{note}</p>
      <button
        type="button"
        disabled={isPending || days.length === 0 || unchanged}
        onClick={() =>
          startTransition(async () => {
            if (!(await savePortDays(playerId, days))) setFailed(true);
          })
        }
        className="btn-primary self-start rounded px-3 py-1 text-sm disabled:opacity-50"
      >
        Save port days
      </button>
      {failed && <p className="text-xs text-red-500">Couldn’t save. Try again.</p>}
    </div>
  );
}
