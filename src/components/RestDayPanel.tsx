"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { decideStormDay, markStormDay, unmarkStormDay } from "@/app/rest/actions";
import { Sheet } from "@/components/AgendaSheets";
import { PortDayPicker } from "@/components/PortDayPicker";
import { formatEventDate } from "@/lib/events";
import { formatBlockRange } from "@/lib/time-blocks";
import type { Recount } from "@/lib/progress/completion";
import type { StormResult } from "@/lib/progress/storm";

const chip = (active: boolean) =>
  `rounded-full border px-2.5 py-1 text-xs transition-colors ${
    active ? "border-foreground/50 bg-foreground/10 font-medium" : "border-foreground/20 text-foreground/60"
  }`;

type Step = { kind: "confirm" } | { kind: "decide"; result: StormResult } | { kind: "unmark" } | null;

// Rest on Today: the first choice of port days, what kind of day it is, and
// marking (or unmarking) a storm. It stays mounted through every change, so
// the storm window keeps its questions while the page behind it refreshes.
export function RestDayPanel({
  playerId,
  today,
  lastShiftedDay,
  isPortDay,
  isStormDay,
  needsPortDays,
  recentStorms,
}: {
  playerId: string;
  today: string;
  // The last date a storm reaches.
  lastShiftedDay: string;
  isPortDay: boolean;
  isStormDay: boolean;
  needsPortDays: boolean;
  // How many storms lately, when there have been many; otherwise null.
  recentStorms: number | null;
}) {
  const [step, setStep] = useState<Step>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const close = () => setStep(null);

  function mark() {
    setNotice(null);
    startTransition(async () => {
      const result = await markStormDay(playerId, today);
      if (result) setStep({ kind: "decide", result });
      else {
        setStep(null);
        setNotice("Couldn’t mark the storm day. Reload the page and try again.");
      }
    });
  }

  function unmark() {
    startTransition(async () => {
      const recount = await unmarkStormDay(playerId, today);
      setStep(null);
      setNotice(recount ? recountNotice(recount) : "Couldn’t unmark it. Reload the page and try again.");
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {needsPortDays && (
        <div className="flex flex-col gap-2 rounded-2xl border border-foreground/20 bg-surface p-4">
          <p className="text-sm font-medium">Choose your port days</p>
          <p className="text-xs text-foreground/60">
            One or two rest days every week. Streaks skip them, so resting never drops one.
          </p>
          <PortDayPicker
            playerId={playerId}
            initial={[]}
            note="This first choice counts from today. Later changes start the following Monday."
          />
        </div>
      )}

      {(isPortDay || isStormDay) && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl border border-foreground/20 bg-surface px-4 py-3">
          <div className="min-w-[12rem] flex-1">
            <p className="text-sm font-medium">
              {isPortDay && isStormDay ? "Port day · storm marked" : isStormDay ? "Storm day" : "Port day"}
            </p>
            <p className="text-xs text-foreground/55">Habits are optional today and your streaks are safe.</p>
          </div>
          {isStormDay && (
            <button
              type="button"
              onClick={() => setStep({ kind: "unmark" })}
              className="link-hover text-xs text-foreground/55"
            >
              Unmark storm
            </button>
          )}
        </div>
      )}

      {recentStorms !== null && (
        <p className="text-xs text-foreground/60">
          {recentStorms} storm days in the last two weeks. It may help to lighten the load or{" "}
          <Link href="/manage#port-days" className="underline underline-offset-2">
            adjust your port days
          </Link>
          .
        </p>
      )}

      {!isStormDay && (
        <button
          type="button"
          onClick={() => {
            setNotice(null);
            setStep({ kind: "confirm" });
          }}
          className="link-hover self-end text-xs text-foreground/55"
        >
          Something big came up? Mark a storm day
        </button>
      )}

      {notice && <p className="text-xs font-medium text-foreground/70">{notice}</p>}

      {step?.kind === "confirm" && (
        <Sheet title="Storm day" subtitle="For the unexpected. Today only." onClose={close}>
          <ul className="flex list-disc flex-col gap-1 pl-4 text-sm text-foreground/70">
            <li>Streaks freeze and habits become optional.</li>
            <li>
              Missions and chores due from today to {formatEventDate(lastShiftedDay)} move one day later.
            </li>
            <li>XP you already earned stays.</li>
            <li>You can unmark it until midnight.</li>
          </ul>
          <button
            type="button"
            disabled={isPending}
            onClick={mark}
            className="btn-primary rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-60"
          >
            {isPending ? "Marking…" : "Mark storm day"}
          </button>
        </Sheet>
      )}

      {step?.kind === "decide" && (
        <StormChoices playerId={playerId} today={today} result={step.result} onClose={close} />
      )}

      {step?.kind === "unmark" && (
        <Sheet title="Unmark storm day?" onClose={close}>
          <p className="text-sm text-foreground/70">
            Dates and work blocks the storm moved go back, except what you changed since. What you did today counts as
            on a normal day.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              disabled={isPending}
              onClick={unmark}
              className="btn-primary rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-60"
            >
              {isPending ? "Unmarking…" : "Unmark"}
            </button>
            <button type="button" onClick={close} className="link-hover text-sm text-foreground/60">
              Keep the storm
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function recountNotice({ bonuses, levelUp }: Recount): string | null {
  const parts = bonuses.map(
    (bonus) =>
      `${bonus.kind === "mission" ? "Progress streak" : "Streak"}: ${bonus.milestone} days! +${bonus.amount} XP`,
  );
  if (levelUp !== null) parts.push(`Level ${levelUp}!`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

// What a storm leaves to the player: preparations that would reach their
// event, and today's work blocks. Everything starts as "leave it", and closing
// changes nothing.
function StormChoices({
  playerId,
  today,
  result,
  onClose,
}: {
  playerId: string;
  today: string;
  result: StormResult;
  onClose: () => void;
}) {
  const [prep, setPrep] = useState<Set<string>>(new Set());
  const [blocks, setBlocks] = useState<Set<string>>(new Set());
  const [isPending, startTransition] = useTransition();
  const chosen = prep.size + blocks.size;

  const set = (current: Set<string>, id: string, on: boolean) => {
    const next = new Set(current);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  };

  function apply() {
    if (chosen === 0) return onClose();
    startTransition(async () => {
      await decideStormDay(playerId, today, {
        prepTaskIds: [...prep],
        blocks: result.blocks.flatMap((block) =>
          block.to && blocks.has(block.blockId) ? [{ blockId: block.blockId, to: block.to }] : [],
        ),
      });
      onClose();
    });
  }

  return (
    <Sheet title="Storm day marked" onClose={onClose}>
      <p className="text-sm text-foreground/70">
        {result.moved === 0
          ? "No deadlines moved on their own."
          : `${result.moved} ${result.moved === 1 ? "deadline" : "deadlines"} moved one day later.`}
      </p>

      {result.prep.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground/45">
            Preparations at their limit
          </h3>
          {result.prep.map((item) => (
            <div key={item.taskId} className="flex flex-col gap-1.5 rounded-lg border border-foreground/20 p-3">
              <p className="text-sm font-medium">{item.title}</p>
              <p className="text-xs text-foreground/55">
                Due {formatEventDate(item.from)} · for “{item.eventTitle}” on {formatEventDate(item.eventDay)}
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  aria-pressed={!prep.has(item.taskId)}
                  onClick={() => setPrep(set(prep, item.taskId, false))}
                  className={chip(!prep.has(item.taskId))}
                >
                  Leave it
                </button>
                <button
                  type="button"
                  aria-pressed={prep.has(item.taskId)}
                  onClick={() => setPrep(set(prep, item.taskId, true))}
                  className={chip(prep.has(item.taskId))}
                >
                  Move to {formatEventDate(item.to)}
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {result.blocks.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground/45">
            Today’s work blocks
          </h3>
          {result.blocks.map((block) => (
            <div key={block.blockId} className="flex flex-col gap-1.5 rounded-lg border border-foreground/20 p-3">
              <p className="text-sm font-medium">{block.title}</p>
              <p className="text-xs text-foreground/55">Today · {formatBlockRange(block.from.start, block.from.end)}</p>
              {block.to ? (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    aria-pressed={!blocks.has(block.blockId)}
                    onClick={() => setBlocks(set(blocks, block.blockId, false))}
                    className={chip(!blocks.has(block.blockId))}
                  >
                    Leave it
                  </button>
                  <button
                    type="button"
                    aria-pressed={blocks.has(block.blockId)}
                    onClick={() => setBlocks(set(blocks, block.blockId, true))}
                    className={chip(blocks.has(block.blockId))}
                  >
                    Move to {formatEventDate(block.to.date)}, {formatBlockRange(block.to.start, block.to.end)}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-foreground/55">No free slot in the coming week, so it stays.</p>
              )}
            </div>
          ))}
        </section>
      )}

      <button
        type="button"
        disabled={isPending}
        onClick={apply}
        className="btn-primary rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-60"
      >
        {chosen === 0 ? "Done" : `Move ${chosen} and finish`}
      </button>
    </Sheet>
  );
}
