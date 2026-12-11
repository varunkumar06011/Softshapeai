// ─────────────────────────────────────────────────────────────────────────────
// reviewSuggestions — suggested Google reviews for the customer review page
// ─────────────────────────────────────────────────────────────────────────────
// Builds a few differently-worded suggestions from the restaurant's name and
// its most-ordered dishes. Wording and dish choice are shuffled per visit, so
// customers do not all post the same text (near-identical reviews are what
// Google's filters remove). The customer always edits the text, or writes
// their own, before posting it on Google themselves.
// ─────────────────────────────────────────────────────────────────────────────

const WITH_DISH = [
  'Had a lovely time at {name}. The {dish} was delicious and the service was quick and friendly.',
  'Really enjoyed the {dish} and {dish2} at {name}. Will definitely come back.',
  'Nice ambience and good service at {name}. The {dish} is a must-try.',
  'Tasty food, good portions and polite staff. Loved the {dish}.',
  'Visited {name} with family and the {dish} was the highlight. Good value for money.',
  'Quick service and well-cooked food. The {dish} and {dish2} were spot on.',
];

const WITHOUT_DISH = [
  'Had a lovely time at {name}. Tasty food and quick, friendly service.',
  'Good food and a nice ambience at {name}. Will visit again.',
  'Polite staff, clean place and well-cooked food. Recommended.',
  'Great experience at {name}. The food was fresh and served hot.',
  'Enjoyed our meal at {name}. Friendly staff and good value for money.',
];

/** Small seeded random generator so a given seed always gives the same order. */
function seededRandom(seed) {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function shuffle(list, rand) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * @param {{ name?: string, dishes?: string[], count?: number, seed?: number }} input
 * @returns {string[]} up to `count` distinct suggestions
 */
export function buildReviewSuggestions({ name, dishes = [], count = 4, seed = Date.now() } = {}) {
  const rand = seededRandom(seed);
  const place = String(name || '').trim() || 'this restaurant';
  const menu = shuffle(
    [...new Set((dishes || []).map((d) => String(d || '').trim()).filter(Boolean))],
    rand,
  );

  const templates = shuffle(menu.length > 0 ? WITH_DISH : WITHOUT_DISH, rand)
    // {dish2} needs a second dish
    .filter((t) => menu.length > 1 || !t.includes('{dish2}'));

  const out = [];
  templates.forEach((template, i) => {
    if (out.length >= count) return;
    const dish = menu[i % Math.max(menu.length, 1)] || '';
    const dish2 = menu[(i + 1) % Math.max(menu.length, 1)] || '';
    const text = template
      .replaceAll('{name}', place)
      .replaceAll('{dish2}', dish2)
      .replaceAll('{dish}', dish);
    if (!out.includes(text)) out.push(text);
  });
  return out;
}
