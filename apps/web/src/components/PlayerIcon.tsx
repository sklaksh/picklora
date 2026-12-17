import { cx } from "./ui";

/*
 * Each player gets their own animal on a colored disc, picked from their account id (or name, for guests),
 * so the same person looks the same in every session and group. 48 animals × 10 colors = 480 looks.
 */

const ANIMALS = [
  "🦊", "🐢", "🦉", "🐙", "🦒", "🐧", "🦦", "🦔", "🐝", "🦩", "🐳", "🦁", "🐯", "🐼", "🐨", "🐸",
  "🦄", "🐬", "🦜", "🐿️", "🦥", "🦘", "🐞", "🦀", "🐌", "🦋", "🐊", "🦭", "🐫", "🦙", "🦬", "🐘",
  "🦏", "🦛", "🐆", "🦓", "🦍", "🐺", "🦝", "🐻", "🐰", "🐹", "🐮", "🐷", "🐔", "🦆", "🦅", "🦈",
];
const COLORS = [
  "bg-[#fde2c8]", "bg-[#d4f0dc]", "bg-[#dbe7fb]", "bg-[#f7d9ec]", "bg-[#fff1b8]",
  "bg-[#e3dcf8]", "bg-[#cdeff0]", "bg-[#f9d6d2]", "bg-[#e6efc6]", "bg-[#ece4da]",
];

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function playerLook(seed: string) {
  const h = hash(seed);
  return { animal: ANIMALS[h % ANIMALS.length], color: COLORS[Math.floor(h / ANIMALS.length) % COLORS.length] };
}

/** `seed`: the account id, or the name for guests. */
export function PlayerIcon({ seed, className = "size-8 text-base" }: { seed: string; className?: string }) {
  const { animal, color } = playerLook(seed);
  return (
    <span aria-hidden className={cx("grid shrink-0 place-items-center rounded-full leading-none", color, className)}>
      {animal}
    </span>
  );
}
