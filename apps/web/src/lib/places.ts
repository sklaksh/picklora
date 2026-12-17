"use client";

/*
 * Venue suggestions from Google Places (API "New"), called straight from the browser.
 * The key is public by design: restrict it to picklora.com in Google Cloud and enable only the Places API.
 */

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
const BASE = "https://places.googleapis.com/v1";

export interface PlaceSuggestion {
  /** What goes in the venue box, e.g. "Pecos Park". */
  name: string;
  /** Shown under the name to tell places apart, e.g. "Phoenix, AZ". */
  detail?: string;
}

export const placesAvailable = () => !!KEY;

async function call<T>(path: string, body: object, fieldMask?: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${BASE}/${path}`, {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": KEY!,
      ...(fieldMask && { "X-Goog-FieldMask": fieldMask }),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Places ${response.status}`);
  return response.json();
}

interface AutocompleteResponse {
  suggestions?: { placePrediction?: { structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } } } }[];
}

/** Places matching what's been typed. Pass the same session token for every keystroke of one search (Google bills per session). */
export async function autocompletePlaces(input: string, sessionToken: string, signal?: AbortSignal): Promise<PlaceSuggestion[]> {
  const data = await call<AutocompleteResponse>("places:autocomplete", { input, sessionToken, includedRegionCodes: ["us"] }, undefined, signal);
  return (data.suggestions ?? []).flatMap(({ placePrediction }) => {
    const main = placePrediction?.structuredFormat?.mainText?.text;
    return main ? [{ name: main, detail: placePrediction?.structuredFormat?.secondaryText?.text }] : [];
  });
}

interface SearchTextResponse {
  places?: { displayName?: { text: string }; shortFormattedAddress?: string }[];
}

/** Pickleball courts closest to a point. */
export async function courtsNear(latitude: number, longitude: number): Promise<PlaceSuggestion[]> {
  const data = await call<SearchTextResponse>(
    "places:searchText",
    {
      textQuery: "pickleball courts",
      locationBias: { circle: { center: { latitude, longitude }, radius: 10000 } },
      rankPreference: "DISTANCE",
      pageSize: 5,
    },
    "places.displayName,places.shortFormattedAddress",
  );
  return (data.places ?? []).flatMap((place) => (place.displayName ? [{ name: place.displayName.text, detail: place.shortFormattedAddress }] : []));
}

export function currentPosition(): Promise<GeolocationCoordinates> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("Location isn't available on this device."));
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(position.coords),
      (error) => reject(new Error(error.code === error.PERMISSION_DENIED ? "Location is turned off for this site." : "Couldn't find your location.")),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  });
}
