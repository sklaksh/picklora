-- Group saves happen on the server, in one transaction, so the rules hold even with two phones saving at once:
--   * A group has at least one player.
--   * An owner can't have two groups with exactly the same people. Accounts match by user id; guests by
--     spelling, ignoring case and surrounding spaces. Other people's groups don't count.
--   * Only the owner changes the players. Members can still leave on their own.
-- Clients call create_group / set_group_members; direct inserts into groups and group_members are closed.

-- 'user:<id>' or 'guest:<lowercased name>', sorted and de-duplicated: two groups have the same people when these match.
create function public.group_member_keys(members jsonb) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(k order by k), '{}') from (
    select distinct case
      when nullif(m ->> 'user_id', '') is not null then 'user:' || (m ->> 'user_id')::uuid::text
      else 'guest:' || lower(btrim(m ->> 'name'))
    end as k
    from jsonb_array_elements(members) as m
  ) keys
$$;

create function public.group_keys(gid uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(k order by k), '{}') from (
    select distinct case when user_id is not null then 'user:' || user_id::text else 'guest:' || lower(btrim(name)) end as k
    from public.group_members where group_id = gid
  ) keys
$$;

-- Replaces a group's players after checking the rules. Only called from the functions below.
create function public.write_group_members(p_group_id uuid, p_members jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  keys text[];
  same record;
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in with Google first' using errcode = '42501';
  end if;
  if p_members is null or jsonb_typeof(p_members) <> 'array' then
    raise exception 'A group needs at least one player.' using errcode = 'PGEMP';
  end if;
  keys := public.group_member_keys(p_members);
  if cardinality(keys) = 0 then
    raise exception 'A group needs at least one player.' using errcode = 'PGEMP';
  end if;

  -- One save at a time per owner, so two devices can't both create the same group.
  perform pg_advisory_xact_lock(hashtext('picklora.groups:' || auth.uid()::text));
  select g.id, g.name into same
  from public.groups g
  where g.created_by = auth.uid() and g.id <> p_group_id and public.group_keys(g.id) = keys
  limit 1;
  if found then
    raise exception 'This group already exists: %', same.name using errcode = 'PGDUP', detail = same.id::text, hint = same.name;
  end if;

  delete from public.group_members where group_id = p_group_id;
  insert into public.group_members (group_id, user_id, name, rating)
  select distinct on (k) p_group_id, uid, nm, rt
  from (
    select
      nullif(m ->> 'user_id', '')::uuid as uid,
      btrim(m ->> 'name') as nm,
      nullif(m ->> 'rating', '')::numeric as rt,
      case when nullif(m ->> 'user_id', '') is not null then 'user:' || (m ->> 'user_id')::uuid::text else 'guest:' || lower(btrim(m ->> 'name')) end as k,
      ord
    from jsonb_array_elements(p_members) with ordinality as e(m, ord)
  ) rows
  order by k, ord;
end $$;

-- p_name comes from the app's random-name generator; a taken name fails with 23505 and the app tries another.
create function public.create_group(p_name text, p_owner_name text, p_members jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  gid uuid;
begin
  insert into public.groups (name, owner_name, created_by)
  values (btrim(p_name), left(coalesce(p_owner_name, ''), 80), auth.uid())
  returning id into gid;
  perform public.write_group_members(gid, p_members);
  return gid;
end $$;

-- Overwrites, adds and removes all go through here: the app sends the full resulting list.
create function public.set_group_members(p_group_id uuid, p_members jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.groups where id = p_group_id and created_by = auth.uid()) then
    raise exception 'Only the group''s owner can change its players.' using errcode = '42501';
  end if;
  perform public.write_group_members(p_group_id, p_members);
end $$;

revoke execute on function public.write_group_members(uuid, jsonb), public.group_keys(uuid) from public, anon, authenticated;
revoke execute on function public.create_group(text, text, jsonb), public.set_group_members(uuid, jsonb) from public, anon;
grant execute on function public.create_group(text, text, jsonb), public.set_group_members(uuid, jsonb) to authenticated;

-- Close the direct write paths these functions replace. Renaming and deleting a group stay direct.
drop policy "create groups" on public.groups;
drop policy "creator adds members" on public.group_members;
drop policy "creator edits members" on public.group_members;
drop policy "remove or leave" on public.group_members;
create policy "members leave" on public.group_members for delete to authenticated using (user_id = auth.uid());

-- A group with no players left (e.g. the last member left) is deleted. Deferred to commit, so a save
-- that replaces every player in one transaction doesn't trip it halfway through.
create function public.delete_empty_group() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.groups g
  where g.id = old.group_id and not exists (select 1 from public.group_members m where m.group_id = old.group_id);
  return null;
end $$;

create constraint trigger delete_empty_group after delete on public.group_members
  deferrable initially deferred for each row execute function public.delete_empty_group();
