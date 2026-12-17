"use client";

import { db } from "./data";
import { randomGroupName } from "./groupNames";
import { getSupabase } from "./supabase";

/*
 * Groups live on the server only: names must be unique across everyone, which needs a connection.
 * Adding a group to a session copies its members in as ordinary players, which then work offline.
 */

export interface GroupMember {
  id: string;
  userId?: string;
  name: string;
  rating?: number;
}

export interface Group {
  id: string;
  name: string;
  createdBy: string;
  ownerName: string;
  members: GroupMember[];
}

/** "by you" or "by Sam" (first name only). */
export function ownerLabel(group: Group, myId?: string): string {
  if (group.createdBy === myId) return "by you";
  const first = group.ownerName.trim().split(/\s+/)[0];
  return first ? `by ${first}` : "";
}

export type NewMember = Omit<GroupMember, "id">;

const NAME_TAKEN = "23505";

function offline() {
  return !navigator.onLine ? new Error("You're offline. Groups need a connection.") : null;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- rows straight from PostgREST */
const toGroup = (r: any): Group => ({
  id: r.id,
  name: r.name,
  createdBy: r.created_by,
  ownerName: r.owner_name ?? "",
  members: (r.group_members ?? [])
    .map((m: any) => ({ id: m.id, userId: m.user_id ?? undefined, name: m.name, rating: m.rating === null ? undefined : Number(m.rating) }))
    .sort((a: GroupMember, b: GroupMember) => a.name.localeCompare(b.name)),
});
/* eslint-enable @typescript-eslint/no-explicit-any */

const SELECT = "id, name, created_by, owner_name, group_members (id, user_id, name, rating)";

/** Groups I made or belong to, alphabetically. */
export async function fetchMyGroups(): Promise<Group[]> {
  const fail = offline();
  if (fail) throw fail;
  const { data, error } = await getSupabase().from("groups").select(SELECT).order("name");
  if (error) throw error;
  return (data ?? []).map(toGroup);
}

export async function fetchGroup(id: string): Promise<Group | null> {
  const fail = offline();
  if (fail) throw fail;
  const { data, error } = await getSupabase().from("groups").select(SELECT).eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? toGroup(data) : null;
}

/**
 * The owner already has a group with exactly these people (the server checks; see 0004_group_saves.sql).
 * Carries that group so the app can name it and link to it.
 */
export class SameGroupError extends Error {
  constructor(
    readonly groupId: string,
    readonly groupName: string,
  ) {
    super(`This group already exists: ${groupName}`);
  }
}

const toRpcMembers = (members: NewMember[]) => members.map((m) => ({ user_id: m.userId ?? null, name: m.name.trim(), rating: m.rating ?? null }));

function rpcError(error: { code?: string; message: string; details?: string; hint?: string }): Error {
  if (error.code === "PGDUP") return new SameGroupError(error.details ?? "", error.hint ?? "");
  if (error.code === "PGEMP") return new Error("Pick at least one player.");
  return new Error(error.message);
}

/** Makes a group with a random unused name; tries fresh names until one is free. The server enforces the rules. */
export async function createGroup(ownerName: string, members: NewMember[]): Promise<Group> {
  if (members.length === 0) throw new Error("Pick at least one player.");
  const fail = offline();
  if (fail) throw fail;
  const supabase = getSupabase();
  for (let attempt = 0; attempt < 8; attempt++) {
    const { data, error } = await supabase.rpc("create_group", { p_name: randomGroupName(), p_owner_name: ownerName, p_members: toRpcMembers(members) });
    if (error?.code === NAME_TAKEN) continue;
    if (error) throw rpcError(error);
    const group = await fetchGroup(data as string);
    if (!group) throw new Error("Saved, but couldn't load the group. Open Groups to see it.");
    return group;
  }
  throw new Error("Couldn't find a free name. Try again.");
}

/** Returns an error message, or nothing when renamed. */
export async function renameGroup(id: string, name: string): Promise<string | undefined> {
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (!trimmed) return "Give the group a name.";
  const fail = offline();
  if (fail) return fail.message;
  const { error } = await getSupabase().from("groups").update({ name: trimmed }).eq("id", id);
  if (error?.code === NAME_TAKEN) return "Another group already has that name.";
  return error?.message;
}

/** Owner only: the group's players become exactly `members`. Adding, removing and overwriting all come through here. */
export async function setGroupMembers(groupId: string, members: NewMember[]) {
  if (members.length === 0) throw new Error("Pick at least one player.");
  const fail = offline();
  if (fail) throw fail;
  const { error } = await getSupabase().rpc("set_group_members", { p_group_id: groupId, p_members: toRpcMembers(members) });
  if (error) throw rpcError(error);
}

/** A member taking themselves out. If they were the last player, the server deletes the group. */
export async function leaveGroup(memberId: string) {
  const { error } = await getSupabase().from("group_members").delete().eq("id", memberId);
  if (error) throw error;
}

export async function deleteGroup(id: string) {
  const { error } = await getSupabase().from("groups").delete().eq("id", id);
  if (error) throw error;
}

/** Accounts from sessions on this device, for adding to a group. Newest name wins; excludes `exceptUserId`. */
export async function knownPlayers(exceptUserId?: string): Promise<NewMember[]> {
  const players = new Map<string, NewMember>();
  for (const p of (await db.participants.toArray()).sort((a, b) => a.createdAt - b.createdAt)) {
    if (p.userId && p.userId !== exceptUserId) players.set(p.userId, { userId: p.userId, name: p.name, rating: p.rating });
  }
  return [...players.values()].sort((a, b) => a.name.localeCompare(b.name));
}
