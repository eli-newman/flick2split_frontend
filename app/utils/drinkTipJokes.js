/**
 * Short, original one-liners shown under the "Tip doesn't include drinks" badge.
 * Written as banter from an anonymous friend at the table, not real reviews.
 */
export const DRINK_TIP_JOKES = [
  { text: "Tipping on a $14 beer? The bartender already did the pouring, not the cooking.", tag: "your friend who ordered water" },
  { text: "My soda came with a straw and zero personality. No tip for the straw.", tag: "your friend with the Diet Coke" },
  { text: "The wine opened itself. Okay, someone opened it. Still not cooking.", tag: "your friend who swirls everything" },
  { text: "I tip for the burger. The beer just showed up cold and did its job.", tag: "your friend who got the IPA" },
  { text: "Coffee is just beans that took a bath. Respect, but no tip.", tag: "your friend on their third espresso" },
  { text: "Twenty percent of a cocktail is basically a down payment on another cocktail.", tag: "your friend doing the math" },
  { text: "Nobody grilled my lemonade. It arrived as juice and stayed juice.", tag: "your friend who ordered lemonade" },
  { text: "The tap water is free, and so is my tip on it.", tag: "your friend who ordered water" },
  { text: "Tip the kitchen. The fridge just kept things cold.", tag: "your friend guarding the nachos" },
  { text: "My mocktail had a tiny umbrella. Cute, but umbrellas don't earn tips.", tag: "your friend with the tiny umbrella" },
  { text: "Drinks are here for the vibes. Vibes don't get a percentage.", tag: "your friend vibing" },
  { text: "The chef cooked. The bottle just waited patiently on a shelf.", tag: "your friend reading the wine list" },
];

/** Pick a random joke index, different from the current one when possible. */
export function nextJokeIndex(current = -1) {
  const n = DRINK_TIP_JOKES.length;
  if (n <= 1) return 0;
  let idx = Math.floor(Math.random() * n);
  if (idx === current) idx = (idx + 1 + Math.floor(Math.random() * (n - 1))) % n;
  return idx;
}
