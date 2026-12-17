/** Random, pickleball-flavored group names, at most five words, e.g. "Sneaky Kitchen Coyotes" or "Bandits of the Baseline". */

const ADJECTIVES = [
  "Sneaky", "Sunburnt", "Midnight", "Fearless", "Rowdy", "Polite", "Spicy", "Caffeinated", "Unbothered", "Legendary",
  "Mighty", "Crafty", "Dusty", "Electric", "Gentle", "Golden", "Lucky", "Restless", "Salty", "Smooth",
  "Turbo", "Velvet", "Wobbly", "Zesty", "Breezy", "Cosmic", "Feral", "Humble", "Sassy", "Tireless",
];
const COURT = [
  "Kitchen", "Dink", "Baseline", "Lob", "Drop Shot", "Erne", "Paddle", "Volley", "Sideline", "Net", "Spin", "Rally", "Smash", "Third Shot",
];
const CREWS = [
  "Coyotes", "Bandits", "Roadrunners", "Pickles", "Cactus Club", "Collective", "Society", "Syndicate", "Dynasty", "Gang",
  "Gila Monsters", "Jackrabbits", "Owls", "Hawks", "Scorpions", "Wizards", "Misfits", "Rebels", "Pirates", "Legends",
  "Javelinas", "Squad", "Crew", "Committee", "Union",
];
const PLACES = ["Kitchen", "Baseline", "Kitchen Line", "Desert", "Night Courts", "Sideline", "Net"];

const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

export function randomGroupName(): string {
  let name = candidate();
  while (name.split(" ").length > 5) name = candidate();
  return name;
}

function candidate(): string {
  switch (Math.floor(Math.random() * 4)) {
    case 0:
      return `${pick(ADJECTIVES)} ${pick(COURT)} ${pick(CREWS)}`;
    case 1:
      return `The ${pick(ADJECTIVES)} ${pick(CREWS)}`;
    case 2:
      return `${pick(CREWS)} of the ${pick(PLACES)}`;
    default:
      return `${pick(COURT)} ${pick(CREWS)}`;
  }
}
