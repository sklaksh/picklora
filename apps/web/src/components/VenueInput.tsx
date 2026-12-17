"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState } from "react";
import { Icon, inputClass } from "./ui";
import { recentVenues } from "@/lib/history";
import { autocompletePlaces, courtsNear, currentPosition, placesAvailable, type PlaceSuggestion } from "@/lib/places";

const MAX = 60;

/**
 * Venue box with a "use my location" button, Google place suggestions while typing,
 * and the user's three most recent venues below a divider.
 */
export function VenueInput({ value, onChange, userId }: { value: string; onChange: (venue: string) => void; userId?: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const tokenRef = useRef<string | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState<PlaceSuggestion[]>([]);
  const [nearby, setNearby] = useState<PlaceSuggestion[] | null>(null);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string>();
  const recent = useLiveQuery(() => (userId ? recentVenues(userId) : []), [userId]) ?? [];

  const query = value.trim();
  const searching = placesAvailable() && open && query.length >= 2 && !nearby;

  // Ask Google once typing pauses; a newer keystroke cancels the older request.
  useEffect(() => {
    if (!searching) return;
    tokenRef.current ??= crypto.randomUUID();
    const controller = new AbortController();
    const timer = setTimeout(() => {
      autocompletePlaces(query, tokenRef.current!, controller.signal)
        .then(setTyped)
        .catch(() => {});
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searching, query]);

  // Close when tapping anywhere outside (buttons don't take focus on iOS, so blur alone isn't enough).
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  function choose(venue: string) {
    onChange(venue.slice(0, MAX));
    setOpen(false);
    setNearby(null);
    setTyped([]);
    tokenRef.current = undefined;
  }

  async function locate() {
    setError(undefined);
    setLocating(true);
    try {
      const { latitude, longitude } = await currentPosition();
      const courts = await courtsNear(latitude, longitude);
      if (courts.length === 0) setError("No courts found near you. Type the venue instead.");
      setNearby(courts);
      setOpen(true);
    } catch (e) {
      setError(e instanceof Error && e.message.startsWith("Places") ? "Couldn't look up courts near you." : String((e as Error).message));
    } finally {
      setLocating(false);
    }
  }

  const places = nearby ?? (searching ? typed : []);
  const recentShown = recent.filter((venue) => venue.toLowerCase().includes(query.toLowerCase()) && venue !== value);
  const showList = open && (places.length > 0 || recentShown.length > 0);

  return (
    <div ref={boxRef} className="relative grid gap-1.5">
      <div className="flex gap-2">
        <input
          className={inputClass}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setNearby(null);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
          placeholder="e.g. Mosswood Park"
          maxLength={MAX}
          role="combobox"
          aria-expanded={showList}
          aria-controls="venue-options"
          autoComplete="off"
        />
        {placesAvailable() && (
          <button
            type="button"
            onClick={locate}
            disabled={locating}
            aria-label="Courts near my location"
            title="Courts near my location"
            className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-surface text-accent transition hover:bg-surface-2 active:scale-[0.96] disabled:opacity-50"
          >
            <Icon name="locate" className={locating ? "size-5 animate-pulse" : "size-5"} />
          </button>
        )}
      </div>
      {error && <span className="text-xs text-danger">{error}</span>}
      {showList && (
        <div id="venue-options" role="listbox" className="absolute inset-x-0 top-12 z-20 overflow-hidden rounded-xl border border-line bg-surface shadow-lg">
          {places.length > 0 && (
            <>
              <p className="px-3 pt-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted">{nearby ? "Courts near you" : "Suggestions"}</p>
              {places.map((place, i) => (
                <Option key={`${place.name}-${i}`} icon="pin" name={place.name} detail={place.detail} onChoose={() => choose(place.name)} />
              ))}
            </>
          )}
          {recentShown.length > 0 && (
            <>
              <p className={`px-3 pt-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted ${places.length > 0 ? "mt-1 border-t border-line" : ""}`}>
                Recent
              </p>
              {recentShown.map((venue) => (
                <Option key={venue} icon="history" name={venue} onChoose={() => choose(venue)} />
              ))}
            </>
          )}
          {places.length > 0 && <p className="px-3 pb-2 pt-1 text-right text-[11px] text-muted">Places from Google</p>}
        </div>
      )}
    </div>
  );
}

function Option({ icon, name, detail, onChoose }: { icon: "pin" | "history"; name: string; detail?: string; onChoose: () => void }) {
  return (
    <button type="button" role="option" aria-selected={false} onClick={onChoose} className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left hover:bg-surface-2">
      <Icon name={icon} className="size-4 shrink-0 text-muted" />
      <span className="min-w-0">
        <span className="block truncate text-sm">{name}</span>
        {detail && <span className="block truncate text-xs text-muted">{detail}</span>}
      </span>
    </button>
  );
}
