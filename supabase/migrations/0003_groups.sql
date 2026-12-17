-- Groups: a saved set of players anyone can drop into a session.
--   * Anyone signed in can create one; it gets a random name the app picks. Names are unique, ignoring case.
--   * The creator renames it and edits its members. Members see it in their list and can leave it.
--   * Members are accounts (user_id) or guests (name only), like session participants.
-- Sessions: anyone playing in a session can now add players (one at a time or a whole group),
-- and can remove the ones they added. Organizers still manage everyone.

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_by uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now()
);
create unique index groups_name_unique on public.groups (lower(btrim(name)));

create table public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups on delete cascade,
  user_id uuid references auth.users on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  rating numeric check (rating between 1 and 8),
  created_at timestamptz not null default now(),
  unique (group_id, user_id)
);
create index group_members_group on public.group_members (group_id);
create index group_members_user on public.group_members (user_id);

-- security definer so policies can look across rows without recursing into themselves.
create function public.owns_group(gid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.groups where id = gid and created_by = auth.uid())
$$;

create function public.in_group(gid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.owns_group(gid)
    or exists (select 1 from public.group_members where group_id = gid and user_id = auth.uid())
$$;

grant execute on function public.owns_group(uuid), public.in_group(uuid) to authenticated;

alter table public.groups enable row level security;
alter table public.group_members enable row level security;

-- created_by is checked directly so a new group is visible to its creator within the insert itself.
create policy "see my groups" on public.groups for select to authenticated using (created_by = auth.uid() or public.in_group(id));
create policy "create groups" on public.groups for insert to authenticated with check (created_by = auth.uid());
create policy "creator renames" on public.groups for update to authenticated using (created_by = auth.uid()) with check (created_by = auth.uid());
create policy "creator deletes" on public.groups for delete to authenticated using (created_by = auth.uid());

create policy "see group members" on public.group_members for select to authenticated using (public.in_group(group_id));
create policy "creator adds members" on public.group_members for insert to authenticated with check (public.owns_group(group_id));
create policy "creator edits members" on public.group_members for update to authenticated
  using (public.owns_group(group_id)) with check (public.owns_group(group_id));
-- The creator removes anyone; members can leave.
create policy "remove or leave" on public.group_members for delete to authenticated using (public.owns_group(group_id) or user_id = auth.uid());

do $$
declare
  t text;
begin
  foreach t in array array['groups', 'group_members']
  loop
    execute format(
      'create policy "no anonymous accounts" on public.%I as restrictive for all to authenticated
         using (coalesce((auth.jwt() ->> ''is_anonymous'')::boolean, false) = false)
         with check (coalesce((auth.jwt() ->> ''is_anonymous'')::boolean, false) = false)',
      t
    );
  end loop;
end $$;

-- Who added each player, so whoever added a group can take people back out. Filled in by the server.
alter table public.participants add column added_by uuid default auth.uid() references auth.users on delete set null;

drop policy "add participants" on public.participants;
create policy "add participants" on public.participants for insert to authenticated
  with check (
    public.is_organizer(session_id)
    or (user_id = auth.uid() and public.can_view(session_id))
    or (public.is_member(session_id) and added_by = auth.uid())
  );

drop policy "remove participants" on public.participants;
create policy "remove participants" on public.participants for delete to authenticated
  using (public.is_organizer(session_id) or user_id = auth.uid() or added_by = auth.uid());

-- Shown in group lists ("by Sam"); the owner may not be one of the members.
alter table public.groups add column owner_name text not null default '' check (char_length(owner_name) <= 80);
