-- XP system v2, piece 3: port days (planned rest) and storm days (the
-- unexpected). This only ADDS two tables; nothing existing is changed.
-- Safe to run more than once.

-- The player's port days over time: each row applies from its date on.
create table if not exists port_day_settings (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references players(id) on delete cascade,
  effective_from date not null,
  days text[] not null check (
    cardinality(days) between 1 and 2
    and days <@ array['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
  ),
  created_at timestamptz not null default now()
);

create unique index if not exists uq_port_day_settings on port_day_settings (player_id, effective_from);

-- One row per day marked as a storm, with what it moved so it can be undone.
create table if not exists storm_days (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references players(id) on delete cascade,
  day date not null,
  shifts jsonb not null default '[]'::jsonb, -- task deadlines it moved
  block_moves jsonb not null default '[]'::jsonb, -- work blocks it moved
  created_at timestamptz not null default now()
);

create unique index if not exists uq_storm_days on storm_days (player_id, day);

-- Same open access as every other table in this single-player app.
alter table port_day_settings enable row level security;
alter table storm_days enable row level security;
do $$
begin
  create policy "allow_all_port_day_settings" on port_day_settings for all to anon, authenticated using (true) with check (true);
exception
  when duplicate_object then null;
end $$;
do $$
begin
  create policy "allow_all_storm_days" on storm_days for all to anon, authenticated using (true) with check (true);
exception
  when duplicate_object then null;
end $$;
grant select, insert, update, delete on port_day_settings to anon, authenticated;
grant select, insert, update, delete on storm_days to anon, authenticated;
