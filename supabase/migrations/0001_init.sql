-- Picklora schema. Run once in the Supabase SQL Editor.
--
-- Access model:
--   * Anyone with a session link can view it (opening the link registers them as a viewer).
--   * Joined players can enter a first score; only organizers can change a saved one.
--   * Only organizers change the session, events and schedule.
-- Every rule is enforced here with row-level security, not just in the app.

create table public.sessions (
  id uuid primary key,
  name text not null check (char_length(name) between 1 and 60),
  venue text not null default '',
  starts_at text not null,
  courts int not null check (courts between 1 and 30),
  is_dupr boolean not null default false,
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at bigint not null
);

create table public.session_organizers (
  session_id uuid not null references public.sessions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (session_id, user_id)
);

create table public.session_viewers (
  session_id uuid not null references public.sessions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (session_id, user_id)
);

create table public.participants (
  id uuid primary key,
  session_id uuid not null references public.sessions (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  name text not null check (char_length(name) between 1 and 40),
  rating numeric check (rating between 1 and 8),
  created_at bigint not null
);
create index participants_session on public.participants (session_id);
create unique index participants_one_per_user on public.participants (session_id, user_id) where user_id is not null;

create table public.events (
  id uuid primary key,
  session_id uuid not null references public.sessions (id) on delete cascade,
  name text not null,
  format text not null check (format in ('round_robin', 'elimination')),
  mode text not null check (mode in ('singles', 'doubles_fixed', 'doubles_rotating')),
  k int not null check (k between 1 and 3),
  rules jsonb not null,
  targets jsonb not null,
  rounds int,
  seed text not null,
  entries jsonb not null,
  withdrawn jsonb not null default '[]',
  exclude_withdrawn boolean not null default false,
  revision int not null default 1,
  created_at bigint not null
);
create index events_session on public.events (session_id);

-- Round robin schedule. Elimination matches are derived in the app from the bracket.
create table public.matches (
  id text primary key,
  event_id uuid not null references public.events (id) on delete cascade,
  session_id uuid not null references public.sessions (id) on delete cascade,
  revision int not null,
  round int not null,
  position int not null,
  side_a jsonb not null,
  side_b jsonb not null,
  cancelled boolean not null default false
);
create index matches_session on public.matches (session_id);

-- One match per court at a time across the whole session.
create table public.court_slots (
  match_id text primary key,
  session_id uuid not null references public.sessions (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  court int not null,
  assigned_at bigint not null,
  unique (session_id, court)
);

-- Append-only: every save is kept; the latest by device_time counts.
create table public.score_saves (
  id uuid primary key,
  session_id uuid not null references public.sessions (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  match_id text not null,
  side_a jsonb not null,
  side_b jsonb not null,
  games jsonb not null,
  saved_by text not null,
  saved_by_user uuid not null default auth.uid() references auth.users (id),
  device_time bigint not null,
  server_time timestamptz not null default now(),
  base_save_id uuid,
  offline boolean not null default false
);
create index score_saves_session on public.score_saves (session_id);

-- Role checks. security definer so policies can read membership tables without recursion.
create function public.is_organizer(sid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.session_organizers where session_id = sid and user_id = auth.uid())
$$;

create function public.is_member(sid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_organizer(sid)
    or exists (select 1 from public.participants where session_id = sid and user_id = auth.uid())
$$;

create function public.can_view(sid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_member(sid)
    or exists (select 1 from public.session_viewers where session_id = sid and user_id = auth.uid())
$$;

-- The creator becomes the first organizer.
create function public.add_creator_as_organizer() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.session_organizers (session_id, user_id) values (new.id, new.created_by) on conflict do nothing;
  return new;
end $$;

create trigger sessions_add_organizer after insert on public.sessions
  for each row execute function public.add_creator_as_organizer();

-- Opening a session link: knowing the id is what grants view access. Sessions can't be listed otherwise.
create function public.view_session(sid uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.sessions where id = sid) then
    return false;
  end if;
  insert into public.session_viewers (session_id, user_id) values (sid, auth.uid()) on conflict do nothing;
  return true;
end $$;

revoke execute on function public.view_session(uuid) from public, anon;
grant execute on function public.view_session(uuid) to authenticated;

-- Row-level security
alter table public.sessions enable row level security;
alter table public.session_organizers enable row level security;
alter table public.session_viewers enable row level security;
alter table public.participants enable row level security;
alter table public.events enable row level security;
alter table public.matches enable row level security;
alter table public.court_slots enable row level security;
alter table public.score_saves enable row level security;

create policy "view sessions" on public.sessions for select to authenticated
  using (created_by = auth.uid() or public.can_view(id));
create policy "create own sessions" on public.sessions for insert to authenticated
  with check (created_by = auth.uid());
create policy "organizers update sessions" on public.sessions for update to authenticated
  using (public.is_organizer(id)) with check (public.is_organizer(id));
create policy "organizers delete sessions" on public.sessions for delete to authenticated
  using (public.is_organizer(id));

create policy "view organizers" on public.session_organizers for select to authenticated
  using (public.can_view(session_id));
create policy "organizers add organizers" on public.session_organizers for insert to authenticated
  with check (public.is_organizer(session_id));
create policy "organizers remove organizers" on public.session_organizers for delete to authenticated
  using (public.is_organizer(session_id));

create policy "see own viewer rows" on public.session_viewers for select to authenticated
  using (user_id = auth.uid());

create policy "view participants" on public.participants for select to authenticated
  using (public.can_view(session_id));
-- Organizers add anyone; a viewer can add only themselves (joining).
create policy "add participants" on public.participants for insert to authenticated
  with check (public.is_organizer(session_id) or (user_id = auth.uid() and public.can_view(session_id)));
-- Organizers edit anyone; players edit themselves; a viewer can claim an unclaimed guest row as themselves.
create policy "edit participants" on public.participants for update to authenticated
  using (public.is_organizer(session_id) or user_id = auth.uid() or (user_id is null and public.can_view(session_id)))
  with check (public.is_organizer(session_id) or user_id = auth.uid());
create policy "remove participants" on public.participants for delete to authenticated
  using (public.is_organizer(session_id) or user_id = auth.uid());

create policy "view events" on public.events for select to authenticated using (public.can_view(session_id));
create policy "organizers add events" on public.events for insert to authenticated with check (public.is_organizer(session_id));
create policy "organizers edit events" on public.events for update to authenticated
  using (public.is_organizer(session_id)) with check (public.is_organizer(session_id));
create policy "organizers delete events" on public.events for delete to authenticated using (public.is_organizer(session_id));

create policy "view matches" on public.matches for select to authenticated using (public.can_view(session_id));
create policy "organizers add matches" on public.matches for insert to authenticated with check (public.is_organizer(session_id));
create policy "organizers edit matches" on public.matches for update to authenticated
  using (public.is_organizer(session_id)) with check (public.is_organizer(session_id));
create policy "organizers delete matches" on public.matches for delete to authenticated using (public.is_organizer(session_id));

-- Court assignment runs on whichever player's phone saves a score, so any member may update it.
create policy "view courts" on public.court_slots for select to authenticated using (public.can_view(session_id));
create policy "members assign courts" on public.court_slots for insert to authenticated with check (public.is_member(session_id));
create policy "members move courts" on public.court_slots for update to authenticated
  using (public.is_member(session_id)) with check (public.is_member(session_id));
create policy "members clear courts" on public.court_slots for delete to authenticated using (public.is_member(session_id));

create policy "view scores" on public.score_saves for select to authenticated using (public.can_view(session_id));
-- A save with no base is a first score (any member). A save building on an existing one is an edit (organizers only).
create policy "members save scores" on public.score_saves for insert to authenticated
  with check (
    saved_by_user = auth.uid()
    and public.is_member(session_id)
    and (base_save_id is null or public.is_organizer(session_id))
  );
create policy "organizers discard scores" on public.score_saves for delete to authenticated
  using (public.is_organizer(session_id));

grant select, insert, update, delete on all tables in schema public to authenticated;

-- Live updates. Full replica identity so deletes carry session_id for filtering.
alter table public.sessions replica identity full;
alter table public.participants replica identity full;
alter table public.events replica identity full;
alter table public.matches replica identity full;
alter table public.court_slots replica identity full;
alter table public.score_saves replica identity full;
alter publication supabase_realtime add table
  public.sessions, public.participants, public.events, public.matches, public.court_slots, public.score_saves;
