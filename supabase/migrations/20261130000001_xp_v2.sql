-- XP system v2, piece 2 (docs/xp_system_v2.md). This only ADDS things: the old
-- app keeps working after running it, and nothing is converted or deleted.
-- XP starts at zero (decision D10), so there is no data to migrate.
-- Safe to run more than once.

-- Missions have a difficulty; it is fixed at the moment of completing.
alter table tasks add column if not exists difficulty text not null default 'normal';
do $$
begin
  alter table tasks add constraint tasks_difficulty_check check (difficulty in ('easy', 'normal', 'hard'));
exception
  when duplicate_object then null;
end $$;

-- The day a task was last switched on (or scheduled to be). Together with its
-- creation date it decides the bonus for planning ahead.
alter table tasks add column if not exists reactivated_on date;

-- The player's level (0-16). It never goes down.
alter table players add column if not exists xp_level integer not null default 0;

-- The day a goal was completed or abandoned: days with no open goal are not
-- held against the mission streak.
alter table goals add column if not exists closed_on date;

-- Every XP ever earned. The level bar and "XP today" are sums over this.
create table if not exists xp_ledger (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references players(id) on delete cascade,
  source text not null check (
    source in ('mission', 'habit', 'chore', 'event', 'habit_streak', 'mission_streak', 'hito_close', 'goal_close')
  ),
  amount integer not null check (amount > 0),
  day date not null,
  -- Deleting whatever earned it keeps the XP: the link is just cleared.
  area_id uuid references areas(id) on delete set null,
  task_id uuid references tasks(id) on delete set null,
  habit_id uuid references tasks(id) on delete set null,
  event_id uuid references events(id) on delete set null,
  hito_id uuid references milestones(id) on delete set null,
  goal_id uuid references goals(id) on delete set null,
  milestone integer, -- the streak step a bonus paid
  -- A streak bonus belongs to the completion that fired it, and goes with it.
  parent_entry_id uuid references xp_ledger(id) on delete cascade,
  -- For undoing: the kind of day, and the streak as it was just before.
  day_kind text check (day_kind in ('normal', 'port', 'storm')),
  streak_before jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_xp_ledger_player_day on xp_ledger (player_id, day);
create index if not exists idx_xp_ledger_parent on xp_ledger (parent_entry_id);
-- The same thing can never be paid twice.
create unique index if not exists uq_xp_ledger_task_day on xp_ledger (task_id, day)
  where source in ('mission', 'habit', 'chore');
create unique index if not exists uq_xp_ledger_event on xp_ledger (event_id)
  where source = 'event';

-- One row per habit streak, plus one (task_id empty) for the mission streak.
create table if not exists xp_streaks (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references players(id) on delete cascade,
  task_id uuid references tasks(id) on delete cascade,
  streak_count integer not null default 0,
  best integer not null default 0,
  max_milestone_paid integer not null default 0,
  xp_since_last_paid integer not null default 0,
  misses_in_row integer not null default 0,
  -- Every day before this one has already been judged.
  evaluated_until date not null
);

create unique index if not exists uq_xp_streaks_habit on xp_streaks (task_id)
  where task_id is not null;
create unique index if not exists uq_xp_streaks_mission on xp_streaks (player_id)
  where task_id is null;

-- Same open access as every other table in this single-player app.
alter table xp_ledger enable row level security;
alter table xp_streaks enable row level security;
do $$
begin
  create policy "allow_all_xp_ledger" on xp_ledger for all to anon, authenticated using (true) with check (true);
exception
  when duplicate_object then null;
end $$;
do $$
begin
  create policy "allow_all_xp_streaks" on xp_streaks for all to anon, authenticated using (true) with check (true);
exception
  when duplicate_object then null;
end $$;
grant select, insert, update, delete on xp_ledger to anon, authenticated;
grant select, insert, update, delete on xp_streaks to anon, authenticated;
