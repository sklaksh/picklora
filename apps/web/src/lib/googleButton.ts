"use client";

import { getSupabase } from "./supabase";

/*
 * Google Identity Services: Google's own button signs the user in on our page and hands us an ID token,
 * which Supabase verifies. Google's consent screen then names picklora.com instead of the Supabase project URL.
 */

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

interface GoogleId {
  initialize(options: {
    client_id: string;
    nonce: string;
    callback: (response: { credential: string }) => void;
    use_fedcm_for_prompt?: boolean;
    ux_mode?: "popup";
  }): void;
  renderButton(parent: HTMLElement, options: Record<string, unknown>): void;
  /** One Tap: Google's "Continue as …" card for people already signed in to Google on this device. */
  prompt(): void;
  cancel(): void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

let script: Promise<GoogleId> | undefined;

function loadScript(): Promise<GoogleId> {
  script ??= new Promise((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = "https://accounts.google.com/gsi/client";
    tag.async = true;
    tag.onload = () => (window.google ? resolve(window.google.accounts.id) : reject(new Error("Google sign-in didn't load")));
    tag.onerror = () => {
      script = undefined;
      reject(new Error("Google sign-in didn't load"));
    };
    document.head.append(tag);
  });
  return script;
}

/** Google gets the hashed nonce and puts it in the token; Supabase checks it against the raw one. */
async function makeNonce(): Promise<[raw: string, hashed: string]> {
  const raw = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  const hashed = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return [raw, hashed];
}

export const googleButtonAvailable = () => !!CLIENT_ID;

/**
 * Renders Google's sign-in button into `parent`. Rejects if Google's script can't load,
 * so the caller can fall back to the redirect flow.
 */
export async function renderGoogleButton(parent: HTMLElement, onError: (message: string) => void, options: { oneTap?: boolean } = {}) {
  if (!CLIENT_ID) throw new Error("No Google client ID configured");
  const [google, [raw, hashed]] = await Promise.all([loadScript(), makeNonce()]);
  google.initialize({
    client_id: CLIENT_ID,
    nonce: hashed,
    ux_mode: "popup",
    use_fedcm_for_prompt: true,
    callback: async ({ credential }) => {
      const { error } = await getSupabase().auth.signInWithIdToken({ provider: "google", token: credential, nonce: raw });
      if (error) onError(error.message);
    },
  });
  google.renderButton(parent, {
    type: "standard",
    theme: "outline",
    size: "large",
    shape: "pill",
    text: "continue_with",
    logo_alignment: "left",
    // Google pads its frame about 20px beyond this width; keep the frame inside the container.
    width: Math.min(400, (parent.clientWidth || 340) - 20),
  });
  if (options.oneTap) google.prompt();
}

/** Hide the One Tap card, e.g. when leaving the sign-in screen. */
export function cancelOneTap() {
  window.google?.accounts.id.cancel();
}
