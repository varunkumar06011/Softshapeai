import { describe, expect, it } from 'vitest';
import { buildReviewSuggestions } from '../reviewSuggestions';

describe('buildReviewSuggestions', () => {
  it('gives 4 different suggestions using the restaurant name and its dishes', () => {
    const out = buildReviewSuggestions({ name: 'Vgrand Lounge', dishes: ['Chicken Biryani', 'Paneer Tikka', 'Mutton Curry'], seed: 7 });
    expect(out).toHaveLength(4);
    expect(new Set(out).size).toBe(4);
    expect(out.some((s) => s.includes('Vgrand Lounge'))).toBe(true);
    expect(out.every((s) => /Chicken Biryani|Paneer Tikka|Mutton Curry/.test(s))).toBe(true);
    for (const s of out) expect(s).not.toMatch(/\{|\}/);
  });

  it('varies between visits but is repeatable for the same seed', () => {
    const a = buildReviewSuggestions({ name: 'X', dishes: ['A', 'B', 'C'], seed: 1 });
    const b = buildReviewSuggestions({ name: 'X', dishes: ['A', 'B', 'C'], seed: 1 });
    expect(a).toEqual(b);
    const seen = new Set();
    for (let seed = 1; seed <= 20; seed += 1) seen.add(buildReviewSuggestions({ name: 'X', dishes: ['A', 'B', 'C'], seed })[0]);
    expect(seen.size).toBeGreaterThan(1);
  });

  it('works without dishes, with one dish, and without a name', () => {
    const none = buildReviewSuggestions({ name: 'Vgrand', dishes: [], seed: 3 });
    expect(none).toHaveLength(4);
    for (const s of none) expect(s).not.toMatch(/\{|\}|the {2}| and \./);

    const one = buildReviewSuggestions({ name: 'Vgrand', dishes: ['Biryani', ' ', 'Biryani'], seed: 3 });
    expect(one.length).toBeGreaterThan(0);
    for (const s of one) {
      expect(s).not.toMatch(/\{|\}/);
      expect(s).not.toMatch(/Biryani and Biryani/);
    }

    const noName = buildReviewSuggestions({ seed: 5 });
    expect(noName.length).toBeGreaterThan(0);
    for (const s of noName) expect(s).not.toMatch(/undefined|null|\{/);
  });
});
