-- The family's shared record: medicines, the log, daily checks, appointments and the
-- research library, behind a login.
--
-- The rule for every table: row level security is on, and a login reads or writes a row
-- only if that login is in public.members. A login that is not a member sees nothing.
-- Nothing in this file names a person, a medicine or a place. Those are data, not schema.

-- ---------------------------------------------------------------------------------------
-- A schema the API does not serve, for helpers and for the enrolment gate.
-- ---------------------------------------------------------------------------------------

create schema if not exists app_private;
revoke all on schema app_private from public;
grant usage on schema app_private to authenticated;

-- ---------------------------------------------------------------------------------------
-- Who is in the family.
-- ---------------------------------------------------------------------------------------

create table public.members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) between 1 and 40),
  role text not null default 'family' check (role in ('owner', 'family')),
  joined_at timestamptz not null default now()
);

-- Asked by every policy below. It runs as its owner so that the policy on members
-- can ask it without asking itself.
create function app_private.is_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.members m where m.user_id = (select auth.uid()));
$$;

revoke all on function app_private.is_member() from public;
grant execute on function app_private.is_member() to authenticated;

-- ---------------------------------------------------------------------------------------
-- The record's own settings: one row.
-- ---------------------------------------------------------------------------------------

create table public.household (
  id boolean primary key default true check (id),
  app_name text not null default 'Diary' check (char_length(app_name) between 1 and 40),
  -- The home time zone. Every day and clock time in the app is worked out in it.
  time_zone text not null default 'UTC' check (char_length(time_zone) between 1 and 64),
  -- Who can be named as having logged an entry: [{"id": "...", "label": "..."}].
  people jsonb not null default '[]'::jsonb check (jsonb_typeof(people) = 'array'),
  -- Who the app tells people to ask when something is wrong with a login.
  helper text check (helper is null or char_length(helper) between 1 and 40),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------------------
-- The medicine list. A medicine is never deleted, because old entries point to it.
-- One that is no longer taken is archived.
-- ---------------------------------------------------------------------------------------

create table public.medicines (
  id text primary key check (char_length(id) between 1 and 64),
  name text not null check (char_length(name) between 1 and 80),
  role text not null check (role in ('regular', 'breakthrough')),
  shape text not null check (shape in ('round', 'oblong', 'capsule', 'diamond')),
  tone text not null check (tone in ('euc', 'plum', 'harbour')),
  -- The dose as the pharmacy label words it. Typed by the family, never suggested.
  dose text not null default '' check (char_length(dose) <= 200),
  archived boolean not null default false,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

-- ---------------------------------------------------------------------------------------
-- The log. One row for each thing that happened.
-- A removed entry keeps its row and is marked, so every device learns it was removed
-- and an undo can bring it back.
-- ---------------------------------------------------------------------------------------

create table public.events (
  id text primary key check (char_length(id) between 1 and 64),
  type text not null check (type in ('dose', 'pain', 'relief', 'note')),
  at timestamptz not null,
  logged_by text not null check (char_length(logged_by) between 1 and 40),
  medicine_id text references public.medicines (id),
  score smallint check (score between 0 and 10),
  relief text check (relief in ('working', 'wearing_off')),
  note text check (char_length(note) between 1 and 2000),
  removed_at timestamptz,
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint events_one_kind check (
    (type = 'dose' and medicine_id is not null and score is null and relief is null and note is null)
    or (type = 'pain' and score is not null and medicine_id is null and relief is null and note is null)
    or (type = 'relief' and relief is not null and medicine_id is null and score is null and note is null)
    or (type = 'note' and note is not null and medicine_id is null and score is null and relief is null)
  )
);

create index events_updated_at_idx on public.events (updated_at, id);
create index events_at_idx on public.events (at);

-- ---------------------------------------------------------------------------------------
-- The end of day check. One row for each day, as a date in the home time zone.
-- ---------------------------------------------------------------------------------------

create table public.daily_checks (
  day date primary key,
  walk_min smallint check (walk_min between 0 and 1440),
  sleep text check (sleep in ('bad', 'ok', 'good')),
  bowels boolean,
  dizzy boolean,
  fall boolean,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create index daily_checks_updated_at_idx on public.daily_checks (updated_at, day);

-- ---------------------------------------------------------------------------------------
-- Appointments.
-- ---------------------------------------------------------------------------------------

create table public.appointments (
  id text primary key check (char_length(id) between 1 and 64),
  title text not null check (char_length(title) between 1 and 120),
  when_text text not null default '' check (char_length(when_text) <= 120),
  note text not null default '' check (char_length(note) <= 500),
  removed_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

-- ---------------------------------------------------------------------------------------
-- The research library. The family reads it. Only the database's owner writes it.
-- ---------------------------------------------------------------------------------------

create table public.library_groups (
  title text primary key check (char_length(title) between 1 and 80),
  sort_order integer not null default 0
);

create table public.library_articles (
  slug text primary key check (slug ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  title text not null check (char_length(title) between 1 and 160),
  group_title text not null references public.library_groups (title) on update cascade,
  sort_order integer not null default 0,
  pinned boolean not null default false,
  urgent boolean not null default false,
  updated date not null,
  summary text not null default '',
  points jsonb not null default '[]'::jsonb check (jsonb_typeof(points) = 'array'),
  detail text not null default '',
  sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------------------
-- The server, not the device, says when a row last changed and who changed it.
-- Devices ask for "everything changed since", so this time has to be one they cannot set.
-- ---------------------------------------------------------------------------------------

create function app_private.touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create function app_private.stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;

create function app_private.stamp_event()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  if tg_op = 'INSERT' then
    new.created_by := (select auth.uid());
  else
    new.created_by := old.created_by;
  end if;
  return new;
end;
$$;

revoke all on function app_private.touch() from public;
revoke all on function app_private.stamp() from public;
revoke all on function app_private.stamp_event() from public;

create trigger household_touch before insert or update on public.household
  for each row execute function app_private.touch();
create trigger library_articles_touch before insert or update on public.library_articles
  for each row execute function app_private.touch();
create trigger medicines_stamp before insert or update on public.medicines
  for each row execute function app_private.stamp();
create trigger daily_checks_stamp before insert or update on public.daily_checks
  for each row execute function app_private.stamp();
create trigger appointments_stamp before insert or update on public.appointments
  for each row execute function app_private.stamp();
create trigger events_stamp before insert or update on public.events
  for each row execute function app_private.stamp_event();

-- ---------------------------------------------------------------------------------------
-- Row level security: on for every table, default deny.
-- ---------------------------------------------------------------------------------------

alter table public.members enable row level security;
alter table public.household enable row level security;
alter table public.medicines enable row level security;
alter table public.events enable row level security;
alter table public.daily_checks enable row level security;
alter table public.appointments enable row level security;
alter table public.library_groups enable row level security;
alter table public.library_articles enable row level security;

create policy "members read members" on public.members
  for select to authenticated using ((select app_private.is_member()));

create policy "members read household" on public.household
  for select to authenticated using ((select app_private.is_member()));

create policy "members read medicines" on public.medicines
  for select to authenticated using ((select app_private.is_member()));
create policy "members add medicines" on public.medicines
  for insert to authenticated with check ((select app_private.is_member()));
create policy "members change medicines" on public.medicines
  for update to authenticated
  using ((select app_private.is_member())) with check ((select app_private.is_member()));

create policy "members read events" on public.events
  for select to authenticated using ((select app_private.is_member()));
create policy "members add events" on public.events
  for insert to authenticated with check ((select app_private.is_member()));
create policy "members change events" on public.events
  for update to authenticated
  using ((select app_private.is_member())) with check ((select app_private.is_member()));

create policy "members read daily checks" on public.daily_checks
  for select to authenticated using ((select app_private.is_member()));
create policy "members add daily checks" on public.daily_checks
  for insert to authenticated with check ((select app_private.is_member()));
create policy "members change daily checks" on public.daily_checks
  for update to authenticated
  using ((select app_private.is_member())) with check ((select app_private.is_member()));

create policy "members read appointments" on public.appointments
  for select to authenticated using ((select app_private.is_member()));
create policy "members add appointments" on public.appointments
  for insert to authenticated with check ((select app_private.is_member()));
create policy "members change appointments" on public.appointments
  for update to authenticated
  using ((select app_private.is_member())) with check ((select app_private.is_member()));

create policy "members read library groups" on public.library_groups
  for select to authenticated using ((select app_private.is_member()));
create policy "members read library articles" on public.library_articles
  for select to authenticated using ((select app_private.is_member()));

-- ---------------------------------------------------------------------------------------
-- Table privileges, stated outright so they do not depend on a project's defaults.
-- Someone who is not signed in gets nothing. A signed-in login gets the least that the
-- app uses: no deleting anywhere, and no writing to members, household or the library.
-- ---------------------------------------------------------------------------------------

revoke all on public.members, public.household, public.medicines, public.events,
  public.daily_checks, public.appointments, public.library_groups, public.library_articles
  from public, anon, authenticated;

grant select on public.members, public.household, public.library_groups, public.library_articles
  to authenticated;
grant select, insert, update on public.medicines, public.events, public.daily_checks, public.appointments
  to authenticated;

-- ---------------------------------------------------------------------------------------
-- Enrolment: how a login becomes a member.
--
-- Logins are made by the owner in the Supabase dashboard, which confirms the email as it
-- makes them. While enrolment is open, a login whose email is confirmed joins the family,
-- up to a small limit. Once the family is in, enrolment is closed and nobody joins without
-- a deliberate change here. A login that is not a member sees nothing either way.
-- ---------------------------------------------------------------------------------------

create table app_private.enrolment (
  id boolean primary key default true check (id),
  open boolean not null default true,
  max_members integer not null default 4 check (max_members between 0 and 20)
);
alter table app_private.enrolment enable row level security;
insert into app_private.enrolment default values;

create function app_private.enrol_confirmed_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  gate app_private.enrolment%rowtype;
begin
  if new.email_confirmed_at is null then
    return new;
  end if;
  select * into gate from app_private.enrolment where id for update;
  if gate.open is not true then
    return new;
  end if;
  if (select count(*) from public.members) >= gate.max_members then
    return new;
  end if;
  insert into public.members (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
exception
  when others then
    -- A fault here must never stop a login from being made. A login that did not join
    -- sees nothing, and the app tells its owner so.
    return new;
end;
$$;

revoke all on function app_private.enrol_confirmed_user() from public;

create trigger enrol_confirmed_user
  after insert or update of email_confirmed_at on auth.users
  for each row execute function app_private.enrol_confirmed_user();
