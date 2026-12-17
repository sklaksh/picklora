-- Google-only accounts, public and private sessions, 4-character join codes.
--
--   * Public sessions: any signed-in user can see and join them.
--   * Private sessions: entering the session's join code is what grants access. A link alone isn't enough.
--   * Codes are 4 characters, case-insensitive, and skip look-alikes (0/O, 1/I/L) so they're easy to read out.
--   * Accounts that didn't come through Google (anonymous ones from earlier testing) are refused everywhere.

alter table public.sessions
  add column visibility text not null default 'private' check (visibility in ('public', 'private')),
  add column join_code text unique check (join_code ~ '^[A-HJKMNP-Z2-9]{4}$');

-- security definer so the uniqueness check sees every session, not just ones the caller can view.
create function public.new_join_code() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code text;
begin
  loop
    code := '';
    for i in 1..4 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.sessions where join_code = code);
  end loop;
  return code;
end $$;

-- The server owns codes: assigned on insert, never changed by clients.
create function public.protect_join_code() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.join_code := public.new_join_code();
  else
    new.join_code := old.join_code;
  end if;
  return new;
end $$;

create trigger sessions_join_code before insert or update on public.sessions
  for each row execute function public.protect_join_code();

-- Existing sessions get codes too (the update trigger keeps codes, so set them before it matters).
alter table public.sessions disable trigger sessions_join_code;
update public.sessions set join_code = public.new_join_code() where join_code is null;
alter table public.sessions enable trigger sessions_join_code;
alter table public.sessions alter column join_code set not null;

-- Public sessions are visible to every signed-in user.
create or replace function public.can_view(sid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sessions where id = sid and visibility = 'public')
    or public.is_member(sid)
    or exists (select 1 from public.session_viewers where session_id = sid and user_id = auth.uid())
$$;

-- Links no longer grant access by themselves; the app asks what a link leads to, then asks for the code if needed.
drop function public.view_session(uuid);

create function public.session_access(sid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from public.sessions where id = sid) then 'missing'
    when public.can_view(sid) then 'open'
    else 'locked'
  end
$$;

-- Guessing codes is limited to 10 tries per 10 minutes per account.
create table public.join_attempts (
  user_id uuid not null references auth.users (id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index join_attempts_recent on public.join_attempts (user_id, attempted_at);
alter table public.join_attempts enable row level security;

create function public.join_with_code(code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  sid uuid;
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in with Google first';
  end if;
  if (select count(*) from public.join_attempts where user_id = auth.uid() and attempted_at > now() - interval '10 minutes') >= 10 then
    raise exception 'Too many tries. Wait a few minutes and try again.';
  end if;
  insert into public.join_attempts (user_id) values (auth.uid());
  select id into sid from public.sessions where join_code = upper(trim(code));
  if sid is not null then
    insert into public.session_viewers (session_id, user_id) values (sid, auth.uid()) on conflict do nothing;
  end if;
  return sid;
end $$;

revoke execute on function public.session_access(uuid), public.join_with_code(text) from public, anon;
grant execute on function public.session_access(uuid), public.join_with_code(text) to authenticated;

-- Google only: anonymous accounts can't read or write anything.
do $$
declare
  t text;
begin
  foreach t in array array['sessions', 'session_organizers', 'session_viewers', 'participants', 'events', 'matches', 'court_slots', 'score_saves']
  loop
    execute format(
      'create policy "no anonymous accounts" on public.%I as restrictive for all to authenticated
         using (coalesce((auth.jwt() ->> ''is_anonymous'')::boolean, false) = false)
         with check (coalesce((auth.jwt() ->> ''is_anonymous'')::boolean, false) = false)',
      t
    );
  end loop;
end $$;
