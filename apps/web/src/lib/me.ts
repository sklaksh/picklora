"use client";

import { useSyncExternalStore } from "react";
import type { Session as AuthSession } from "@supabase/supabase-js";
import { getSupabase } from "./supabase";
import { adoptLocalData, setSyncUser } from "./sync";

/*
 * Name-only accounts (Supabase anonymous sign-in): friends type a name and get a real account,
 * so the database can tell organizers from players. Email can be linked to the account later.
 */
export interface Me {
  id: string;
  name: string;
}

interface AuthState {
  /** undefined while loading, null when signed out. */
  me: Me | null | undefined;
  error?: string;
}

const LEGACY_KEY = "picklora.me";
const SERVER_STATE: AuthState = { me: undefined };
const listeners = new Set<() => void>();
let state: AuthState = { me: undefined };
let started = false;

function set(next: AuthState) {
  state = next;
  setSyncUser(next.me?.id ?? null);
  listeners.forEach((listener) => listener());
}

/** Identity from before sign-in existed; its data is moved onto the new account. */
function readLegacy(): Me | null {
  try {
    return JSON.parse(localStorage.getItem(LEGACY_KEY) ?? "null");
  } catch {
    return null;
  }
}

function fromSession(session: AuthSession): Me {
  return { id: session.user.id, name: String(session.user.user_metadata?.name ?? "Player") };
}

function start() {
  if (started) return;
  started = true;
  const supabase = getSupabase();
  supabase.auth.onAuthStateChange((_event, session) => {
    if (session) set({ me: fromSession(session) });
  });
  supabase.auth.getSession().then(async ({ data }) => {
    if (data.session) return set({ me: fromSession(data.session) });
    const legacy = readLegacy();
    if (legacy) await signIn(legacy.name);
    else set({ me: null });
  });
}

export async function signIn(name: string) {
  const { data, error } = await getSupabase().auth.signInAnonymously({ options: { data: { name } } });
  const legacy = readLegacy();
  if (error || !data.session) {
    // Offline or sign-in disabled: someone with data from before sign-in can keep working locally.
    if (legacy) return set({ me: legacy, error: "Not signed in. Changes stay on this device for now." });
    const reason = !navigator.onLine
      ? "You're offline. Connect once to sign in."
      : /anonymous/i.test(error?.message ?? "")
        ? "Sign-in isn't switched on yet. In Supabase, enable anonymous sign-ins."
        : (error?.message ?? "Couldn't sign in.");
    return set({ me: null, error: reason });
  }
  if (legacy) {
    await adoptLocalData(legacy.id, data.session.user.id);
    localStorage.removeItem(LEGACY_KEY);
  }
  set({ me: fromSession(data.session) });
}

function subscribe(listener: () => void) {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAuth(): AuthState {
  return useSyncExternalStore(subscribe, () => state, () => SERVER_STATE);
}

/** undefined while loading, null when signed out. */
export function useMe(): Me | null | undefined {
  return useAuth().me;
}
