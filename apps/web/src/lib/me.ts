"use client";

import { useSyncExternalStore } from "react";
import { uid } from "./ids";

/** Stand-in for a signed-in user until Supabase Auth is connected. */
export interface Me {
  id: string;
  name: string;
}

const KEY = "picklora.me";
const listeners = new Set<() => void>();
let cached: Me | null | undefined;

function read(): Me | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
}

export function setMyName(name: string) {
  cached = { id: cached?.id ?? uid(), name };
  try {
    localStorage.setItem(KEY, JSON.stringify(cached));
  } catch {
    // Private mode: keep the name for this visit only.
  }
  listeners.forEach((listener) => listener());
}

/** undefined while rendering on the server, null when no name has been set. */
export function useMe(): Me | null | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => (cached === undefined ? (cached = read()) : cached),
    () => undefined,
  );
}
