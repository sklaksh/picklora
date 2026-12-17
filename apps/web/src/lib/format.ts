import type { PlayMode } from "@picklora/engine";
import type { EventRecord } from "./data";

export const MODE_LABEL: Record<PlayMode, string> = {
  singles: "Singles",
  doubles_fixed: "Doubles",
  doubles_rotating: "Rotating doubles",
};

export function formatLabel(event: Pick<EventRecord, "format" | "k">): string {
  if (event.format === "round_robin") return "Round robin";
  return `${["Single", "Double", "Triple"][event.k - 1] ?? `${event.k}-loss`} elimination`;
}

export function formatWhen(startsAt: string): string {
  const date = new Date(startsAt);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`;
}

/** Value for a datetime-local input: the next half hour. */
export function nextHalfHour(): string {
  const date = new Date();
  date.setMinutes(date.getMinutes() < 30 ? 30 : 60, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
