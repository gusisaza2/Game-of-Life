import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getDateString, getNowTimeString, getTodayDateString } from "@/lib/today";
import { activateScheduledTasks } from "@/lib/scheduled-activation-service";
import { refreshStreaks } from "@/lib/progress/streak-db";
import { getEntriesOn, getTotalXp } from "@/lib/progress/ledger-db";
import { buildRingItems } from "@/lib/progress/ring-items";
import { areaRings, dailyRing } from "@/lib/xp/rings";
import { dayKind, shouldSuggestLighterLoad } from "@/lib/xp/rest-days";
import { addDays } from "@/lib/xp/dates";
import { STORM_PROMPT_WINDOW_DAYS, STORM_SHIFT_DAYS } from "@/lib/xp/constants";
import { getRestCalendar } from "@/lib/progress/rest-db";
import { RestDayPanel } from "@/components/RestDayPanel";
import { ACTION_SOURCES } from "@/lib/xp/ledger";
import { graceNoticeActive } from "@/lib/xp/streak";
import { getMonthlyCompletedDatesByTask } from "@/lib/habit-stats-service";
import { monthlyCompletionStats } from "@/lib/habit-stats";
import { compareByDeadline, todayPlacement } from "@/lib/deadline";
import { TaskSection } from "@/components/TaskSection";
import { TaskBoard } from "@/components/TaskBoard";
import type { BoardTask } from "@/lib/mission-groups";
import { OverduePanel, type OverdueItem } from "@/components/OverduePanel";
import { BacklogList } from "@/components/BacklogList";
import { AgendaSection, type AgendaEvent } from "@/components/AgendaSection";
import { agendaPlacement, compareByStart } from "@/lib/events";
import { EndedBlockPrompt, type EndedBlock } from "@/components/EndedBlockPrompt";
import { toMinutes } from "@/lib/time-blocks";
import { chooseTodayChores } from "@/lib/chores";
import { LevelProgress } from "@/components/LevelProgress";
import { HabitStreakCard } from "@/components/HabitStreakCard";
import { SectionHeading } from "@/components/SectionHeading";
import { AvatarWidget } from "@/components/AvatarWidget";
import { AREA_COLORS, areaColor } from "@/lib/area-colors";
// Ship is deliberately not rendered on Today right now — its visual design
// is a separate, later pass (see CLAUDE.md). The component itself is
// untouched; this screen just doesn't mount it tonight.

export default async function TodayPage() {
  const supabase = await createClient();
  const today = getTodayDateString();

  const { data: player } = await supabase.from("players").select("*").single();

  if (!player) {
    return (
      <main className="flex-1 flex items-center justify-center p-8">
        <p className="text-foreground/60">No player found.</p>
      </main>
    );
  }

  // On-read, no cron: tasks scheduled to "activate tomorrow" switch on once
  // that day arrives (before the tasks are read), and streaks are judged up to
  // yesterday.
  await activateScheduledTasks(player.id, today);
  // Port and storm days: the streaks need them, and so does the screen.
  const restCalendar = getRestCalendar(player.id);

  const [
    { data: tasks },
    { data: logs },
    { data: areas },
    { data: events },
    { data: blockRows },
    { data: milestoneRows },
    { data: goalRows },
    streaks,
    totalXp,
    entriesToday,
    { data: blocksDatedToday },
    calendar,
  ] = await Promise.all([
    supabase
      .from("tasks")
      .select(
        "id, title, tier, area_id, milestone_id, activated_at, created_at, reactivated_on, difficulty, due_date, done_date, event_id, today_pick, priority",
      )
      .eq("player_id", player.id)
      .eq("is_active", true)
      .order("title"),
    supabase
      .from("task_logs")
      .select("task_id")
      .eq("player_id", player.id)
      .eq("completed_date", today),
    supabase.from("areas").select("id, name"),
    // Everything still scheduled, plus whatever was marked today (so a just-
    // finished event keeps reading as done until tomorrow).
    supabase
      .from("events")
      .select(
        "id, title, area_id, event_date, start_time, end_time, location, status, resolved_on",
      )
      .eq("player_id", player.id)
      .or(`status.eq.scheduled,resolved_on.eq.${today}`),
    // Work blocks still planned (today's, plus any whose day passed
    // unmarked) and the ones marked today.
    supabase
      .from("time_blocks")
      .select(
        "id, task_id, block_date, start_time, end_time, status, resolved_on, prompted_at, tasks(title, area_id)",
      )
      .eq("player_id", player.id)
      .or(`status.eq.planned,resolved_on.eq.${today}`),
    // The structure behind the Missions: Goal (project) -> Milestone.
    supabase.from("milestones").select("id, title, goal_id, order_index"),
    supabase.from("goals").select("id, title, area_id"),
    refreshStreaks(player.id, today, restCalendar),
    getTotalXp(player.id),
    getEntriesOn(player.id, today),
    // For the area rings: every block dated today, used or skipped.
    supabase.from("time_blocks").select("task_id").eq("player_id", player.id).eq("block_date", today),
    restCalendar,
  ]);

  const kindToday = dayKind(today, calendar);
  const restDay = kindToday !== "normal";
  const stormSince = addDays(today, -(STORM_PROMPT_WINDOW_DAYS - 1));
  const recentStorms = shouldSuggestLighterLoad(calendar.stormDays, today)
    ? [...calendar.stormDays].filter((d) => d >= stormSince && d <= today).length
    : null;

  const areaNameById = new Map((areas ?? []).map((a) => [a.id, a.name as string]));
  const tasksWithArea = (tasks ?? []).map((t) => ({
    ...t,
    areaName: areaNameById.get(t.area_id),
  }));

  const completedIds = new Set((logs ?? []).map((log) => log.task_id));
  // "XP today" is everything the ledger dated today -- the same XP the level
  // bar adds. The daily ring leaves streak bonuses out.
  const xpToday = entriesToday.reduce((sum, entry) => sum + entry.amount, 0);
  const actionSources: readonly string[] = ACTION_SOURCES;
  const actionXpToday = entriesToday
    .filter((entry) => actionSources.includes(entry.source))
    .reduce((sum, entry) => sum + entry.amount, 0);
  const level: number = player.xp_level;
  const day = { earned: actionXpToday, ...dailyRing(actionXpToday, level) };

  // The five area rings: XP earned out of XP planned today, per area.
  const rings = areaRings(
    (areas ?? []).map((a) => a.id as string),
    buildRingItems({
      today,
      kind: kindToday,
      tasks: tasks ?? [],
      blockTaskIds: new Set((blocksDatedToday ?? []).map((b) => b.task_id as string)),
      events: events ?? [],
      entries: entriesToday,
    }),
  );
  const areaRingList = Object.keys(AREA_COLORS).flatMap((areaName) => {
    const area = (areas ?? []).find((a) => a.name === areaName);
    if (!area) return [];
    const ring = rings[area.id];
    return [{ areaName, fill: ring.fill, extra: ring.extra, color: areaColor(areaName).accent }];
  });

  const avatarConfig = {
    gender: player.avatar_gender as "male" | "female",
    skinTone: player.avatar_skin_tone as string,
    hairStyle: player.avatar_hair_style as "short" | "long" | "bald",
    hairColor: player.avatar_hair_color as string,
    eyeColor: player.avatar_eye_color as string,
  };

  // One-off tasks (Missions and Chores) carry a deadline: Today shows the
  // ones due within the next few days (and any overdue), and the rest wait
  // in the Backlog. Finished ones are done for good. Still-undated legacy
  // tasks keep showing until they get a date.
  // A task the player set aside time for today belongs on today's list even
  // when its deadline is far off -- planning it is what puts it in focus.
  type BlockEmbed = { title: string; area_id: string } | null;
  const blocks = ((blockRows ?? []) as unknown as {
    id: string;
    task_id: string;
    block_date: string;
    start_time: string;
    end_time: string;
    status: string;
    resolved_on: string | null;
    prompted_at: string | null;
    tasks: BlockEmbed;
  }[]).filter(
    (b) =>
      (b.status === "planned" && b.block_date <= today) ||
      (b.status === "done" && b.resolved_on === today),
  );
  const plannedTodayTaskIds = new Set(blocks.map((b) => b.task_id));
  const onToday = tasksWithArea
    .filter((t) => {
      const placement = todayPlacement(t, today);
      return placement === "shown" || (placement === "backlog" && plannedTodayTaskIds.has(t.id));
    })
    .sort(compareByDeadline);
  // Today holds at most CHORES_ON_TODAY open chores: the player's picks
  // first, then ones with a block today, then the most urgent. The rest wait
  // in "See all chores".
  const openChores = tasksWithArea.filter(
    (t) => t.tier === "chore" && !t.done_date && !completedIds.has(t.id),
  );
  const todayChoreIds = new Set(
    chooseTodayChores(
      openChores.map((t) => ({
        id: t.id,
        title: t.title,
        due_date: t.due_date,
        priority: t.priority,
        today_pick: t.today_pick,
        hasBlockToday: plannedTodayTaskIds.has(t.id),
        due: todayPlacement(t, today) === "shown",
      })),
    ),
  );
  const backlog = tasksWithArea
    .filter(
      (t) =>
        todayPlacement(t, today) === "backlog" &&
        !plannedTodayTaskIds.has(t.id) &&
        !todayChoreIds.has(t.id),
    )
    .sort(compareByDeadline);
  const undatedCount = tasksWithArea.filter(
    (t) => t.tier !== "habit" && !t.due_date && !t.done_date,
  ).length;

  // Agenda: events today / soon, ones whose day passed without being marked,
  // and ones finished today. Tasks prepared for an event ride along with it.
  const eventTitleById = new Map((events ?? []).map((e) => [e.id, e.title]));
  const eventItems: AgendaEvent[] = (events ?? [])
    .map((e) => ({ event: e, kind: agendaPlacement(e, today) }))
    .filter((x): x is { event: NonNullable<typeof events>[number]; kind: AgendaEvent["kind"] } =>
      x.kind !== "hidden",
    )
    .sort((a, b) => compareByStart(a.event, b.event))
    .map(({ event, kind }) => ({
      id: event.id,
      title: event.title,
      event_date: event.event_date,
      start_time: event.start_time,
      end_time: event.end_time,
      location: event.location,
      areaName: areaNameById.get(event.area_id),
      kind,
      itemType: "event" as const,
      prepTasks: tasksWithArea
        .filter((t) => t.event_id === event.id && !t.done_date)
        .map((t) => t.title),
    }));
  const blockItems: AgendaEvent[] = blocks.map((b) => ({
    id: b.id,
    title: b.tasks?.title ?? "Task",
    event_date: b.block_date,
    start_time: b.start_time,
    end_time: b.end_time,
    location: null,
    areaName: b.tasks ? areaNameById.get(b.tasks.area_id) : undefined,
    kind: b.status === "done" ? "done" : b.block_date < today ? "unresolved" : "upcoming",
    itemType: "block" as const,
    prepTasks: [],
  }));
  const agenda = [...eventItems, ...blockItems].sort(compareByStart);

  // Planned blocks whose time has passed and that the player hasn't been
  // asked about yet: Today asks once ("Your work block ended").
  const nowTime = getNowTimeString();
  const endedBlocks: EndedBlock[] = blocks
    .filter(
      (b) =>
        b.status === "planned" &&
        !b.prompted_at &&
        (b.block_date < today || toMinutes(b.end_time) <= toMinutes(nowTime)),
    )
    .sort((a, b) => a.block_date.localeCompare(b.block_date) || a.start_time.localeCompare(b.start_time))
    .map((b) => ({
      id: b.id,
      taskId: b.task_id,
      title: b.tasks?.title ?? "Task",
      date: b.block_date,
      start: b.start_time,
      end: b.end_time,
      // Already checked off today: no need to ask whether it's finished.
      taskCompleted: completedIds.has(b.task_id),
    }));

  const habits = onToday.filter((t) => t.tier === "habit");
  const mainTasks = onToday
    .filter((t) => t.tier === "main_task")
    .map((t) => ({ ...t, eventTitle: t.event_id ? eventTitleById.get(t.event_id) : undefined }));
  // Today's Missions with their place in the Goal -> Milestone structure; the
  // board below organizes and filters them the way the player chooses.
  const milestoneById = new Map((milestoneRows ?? []).map((m) => [m.id, m]));
  const goalById = new Map((goalRows ?? []).map((g) => [g.id, g]));
  const boardMissions: BoardTask[] = mainTasks.map((t) => {
    const milestone = t.milestone_id ? milestoneById.get(t.milestone_id) : undefined;
    const goal = milestone ? goalById.get(milestone.goal_id) : undefined;
    return {
      id: t.id,
      title: t.title,
      areaName: t.areaName,
      due_date: t.due_date,
      priority: t.priority,
      eventTitle: t.eventTitle,
      goalId: goal?.id ?? "none",
      goalTitle: goal?.title ?? "Other Missions",
      goalAreaName: goal ? areaNameById.get(goal.area_id) : undefined,
      milestoneId: milestone?.id ?? "none",
      milestoneTitle: milestone?.title ?? "No milestone",
      milestoneOrder: milestone?.order_index ?? 9999,
    };
  });

  // Open Missions/Chores whose date has passed: offered for rescheduling in
  // bulk (Missions are labelled with their Goal, Chores with "Chores").
  const overdueItems: OverdueItem[] = onToday
    .filter((t) => t.tier !== "habit" && t.due_date && t.due_date < today && !completedIds.has(t.id))
    .sort(compareByDeadline)
    .map((t) => {
      const milestone = t.milestone_id ? milestoneById.get(t.milestone_id) : undefined;
      const goal = milestone ? goalById.get(milestone.goal_id) : undefined;
      return {
        id: t.id,
        title: t.title,
        due_date: t.due_date as string,
        group: t.tier === "chore" ? "Chores" : (goal?.title ?? "Other Missions"),
      };
    });

  // Today's chore list: the ones holding a slot, plus whatever was finished
  // today (those sit in the Completed folder).
  const chores = [
    ...tasksWithArea.filter((t) => todayChoreIds.has(t.id)),
    ...onToday.filter((t) => t.tier === "chore" && (completedIds.has(t.id) || t.done_date)),
  ].map((t) => ({ ...t, eventTitle: t.event_id ? eventTitleById.get(t.event_id) : undefined }));

  // Habit Stats — this month's completion rate, shown right on the card so
  // it stays visible even when "days in a row" is 0 (design discussion:
  // the streak resetting shouldn't feel like starting from nothing).
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthlyDatesByHabit = await getMonthlyCompletedDatesByTask(
    player.id,
    habits.map((h) => h.id),
    monthStart,
    today,
  );

  return (
    <main className="flex-1 flex flex-col items-center gap-6 p-6 sm:p-12">
      <div className="w-full max-w-md flex flex-col gap-5">
        <header className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold tracking-tight">Today</h1>
          <div className="flex items-center gap-3">
            <Link href="/plan" className="link-hover text-sm text-foreground/50">
              Plan →
            </Link>
            <Link href="/manage" className="link-hover text-sm text-foreground/50">
              Manage →
            </Link>
            <AvatarWidget playerId={player.id} config={avatarConfig} rings={areaRingList} day={day} />
          </div>
        </header>

        <div className="flex flex-col gap-4 rounded-2xl border border-foreground/20 bg-surface p-5">
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-medium uppercase tracking-wide text-foreground/45">
              XP today
            </span>
            <span
              key={xpToday}
              className="text-2xl font-semibold tabular-nums xp-today-pop"
            >
              {xpToday}
            </span>
          </div>

          <div className="h-px bg-foreground/10" />

          <LevelProgress
            level={level}
            totalXp={totalXp}
            missionStreak={streaks.mission?.state ?? null}
            restDay={restDay}
          />
        </div>

        <RestDayPanel
          playerId={player.id}
          today={today}
          lastShiftedDay={addDays(today, STORM_SHIFT_DAYS - 1)}
          isPortDay={kindToday === "port"}
          isStormDay={calendar.stormDays.has(today)}
          needsPortDays={calendar.portDays.length === 0}
          recentStorms={recentStorms}
        />
      </div>

      <AgendaSection events={agenda} playerId={player.id} today={today} nowTime={nowTime} />
      <EndedBlockPrompt blocks={endedBlocks} playerId={player.id} today={today} nowTime={nowTime} />

      {habits.length > 0 && (
        <div className="w-full max-w-md flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <SectionHeading className="text-xs font-semibold uppercase tracking-wide text-foreground/45">
              {restDay ? "Habit Streaks · optional today" : "Habit Streaks"}
            </SectionHeading>
            <Link href="/habit-stats" className="link-hover text-xs text-foreground/45">
              Habit Stats →
            </Link>
          </div>
          <div className="flex flex-col gap-2">
            {habits.map((habit) => {
              const activatedDate = getDateString(new Date(habit.activated_at));
              const monthly = monthlyCompletionStats(
                activatedDate,
                today,
                monthlyDatesByHabit.get(habit.id) ?? [],
              );
              const streak = streaks.habits.get(habit.id);
              return (
                <HabitStreakCard
                  key={habit.id}
                  taskId={habit.id}
                  title={habit.title}
                  areaName={habit.areaName}
                  streak={streak?.state.count ?? 0}
                  best={streak?.best ?? 0}
                  missedLast={streak ? graceNoticeActive(streak.state) : false}
                  optional={restDay}
                  completed={completedIds.has(habit.id)}
                  playerId={player.id}
                  today={today}
                  monthlyCompleted={monthly.completed}
                  monthlyDaysActive={monthly.daysActive}
                />
              );
            })}
          </div>
        </div>
      )}

      {undatedCount > 0 && (
        <Link
          href="/manage#deadlines"
          className="w-full max-w-md rounded-xl border border-foreground/20 bg-surface px-4 py-3 text-sm text-foreground/70 transition-colors hover:bg-surface-hover"
        >
          {undatedCount} {undatedCount === 1 ? "task needs" : "tasks need"} a deadline{" "}
          <span className="text-foreground/45">— set dates →</span>
        </Link>
      )}

      <div className="w-full max-w-md flex flex-col gap-6">
        <OverduePanel items={overdueItems} today={today} />
        <TaskBoard
          kind="mission"
          mode="today"
          tasks={boardMissions}
          completedIds={completedIds}
          playerId={player.id}
          today={today}
        />
        <div className="flex w-full max-w-md flex-col gap-2">
          <TaskSection
            title="Chores"
            tasks={chores}
            completedIds={completedIds}
            playerId={player.id}
            today={today}
          />
          <Link href="/chores" className="link-hover self-start text-xs text-foreground/55">
            See all chores ({openChores.length}) →
          </Link>
        </div>
        <BacklogList tasks={backlog} today={today} />
      </div>
    </main>
  );
}
