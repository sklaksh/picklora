"use client";

import { useSyncExternalStore } from "react";
import type { Session as AuthSession } from "@supabase/supabase-js";
import { db } from "./data";
import { finishGoogleRedirect, forgetGoogleAccount } from "./googleButton";
import { getSupabase } from "./supabase";
import { adoptLocalData, setSyncUser } from "./sync";

/*
 * Google sign-in only. Accounts from earlier name-only testing are signed out; the database refuses them anyway.
 * The session persists on the device, so the app keeps working offline after the first sign-in.
 */
export interface Me {
  id: string;
  name: string;
  email?: string;
  avatarUrl?: string;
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

function fromSession(session: AuthSession): Me {
  const meta = session.user.user_metadata ?? {};
  return {
    id: session.user.id,
    name: String(meta.full_name ?? meta.name ?? session.user.email ?? "Player"),
    email: session.user.email,
    avatarUrl: meta.avatar_url ?? meta.picture,
  };
}

/** Data made on this device before accounts existed moves onto the Google account once. */
async function adoptLegacy(userId: string) {
  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) ?? "null");
    if (legacy?.id) {
      await adoptLocalData(legacy.id, userId);
      localStorage.removeItem(LEGACY_KEY);
    }
  } catch {
    // Nothing to adopt.
  }
}

function accept(session: AuthSession | null) {
  if (!session || session.user.is_anonymous) return set({ me: null, error: state.error });
  set({ me: fromSession(session) });
  // Drop the ?code= left by the Google redirect.
  const url = new URL(window.location.href);
  if (url.searchParams.has("code")) {
    url.searchParams.delete("code");
    window.history.replaceState(window.history.state, "", url);
  }
  void adoptLegacy(session.user.id);
}

function start() {
  if (started) return;
  started = true;
  const supabase = getSupabase();
  // Don't call Supabase inside this callback (it can deadlock); just record the result.
  supabase.auth.onAuthStateChange((_event, session) => setTimeout(() => accept(session), 0));
  finishGoogleRedirect().then(async (redirect) => {
    if (redirect?.returnTo && !["/", "/app"].includes(redirect.returnTo)) return window.location.replace(redirect.returnTo);
    const { data, error } = await supabase.auth.getSession();
    if (data.session?.user.is_anonymous) await supabase.auth.signOut({ scope: "local" });
    const message = redirect?.error ?? error?.message;
    if (message) set({ me: null, error: message });
    accept(data.session?.user.is_anonymous ? null : data.session);
  });
}

export async function signInWithGoogle() {
  if (!navigator.onLine) return set({ me: null, error: "You're offline. Connect once to sign in." });
  const { error } = await getSupabase().auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: window.location.href },
  });
  if (error) set({ me: null, error: error.message });
}

/** Signs out and clears this device's copy, so the next person doesn't see or upload it. */
export async function signOut() {
  await getSupabase().auth.signOut({ scope: "local" });
  await forgetGoogleAccount();
  db.close();
  await db.delete();
  // A full reload on purpose: the app needs a fresh database instance after deleting this one.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/app");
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
