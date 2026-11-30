import { PortDayPicker } from "@/components/PortDayPicker";
import { SectionHeading } from "@/components/SectionHeading";
import { formatEventDate } from "@/lib/events";
import type { PortHistory } from "@/lib/progress/rest-db";
import { listWeekdays } from "@/lib/weekday-names";
import { valueOn } from "@/lib/xp/dates";

// The weekly rest days: what counts now, and any change waiting for Monday.
export function PortDaysSection({
  playerId,
  history,
  today,
}: {
  playerId: string;
  history: PortHistory;
  today: string;
}) {
  const current = valueOn(history, today);
  const pending = history.find((version) => version.effectiveFrom > today);

  return (
    <section id="port-days" className="w-full max-w-md flex flex-col gap-3">
      <SectionHeading>Port days</SectionHeading>
      <p className="text-xs text-foreground/50">
        One or two rest days every week. Streaks skip them and habits are optional.
      </p>
      <p className="text-sm">{current ? `Now: ${listWeekdays(current)}` : "Not chosen yet."}</p>
      {pending && (
        <p className="text-sm text-foreground/70">
          From {formatEventDate(pending.effectiveFrom)}: {listWeekdays(pending.value)}
        </p>
      )}
      <PortDayPicker
        // A saved change starts the picker again from the new choice.
        key={`${history.length}-${(pending?.value ?? current ?? []).join()}`}
        playerId={playerId}
        initial={pending?.value ?? current ?? []}
        note={
          current
            ? "Changes start next Monday."
            : "This first choice counts from today. Later changes start the following Monday."
        }
      />
    </section>
  );
}
