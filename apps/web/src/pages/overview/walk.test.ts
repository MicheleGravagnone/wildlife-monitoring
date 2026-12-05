import { describe, expect, it } from 'vitest';
import { SPECIES } from '../../lib/species';
import { captionAt, CAST, place, STOPS, viewAt } from './walk';

const wide = 1265 / 650;

describe('the walk', () => {
  it('meets every species once, two at a stop', () => {
    expect(CAST.map((c) => c.key).sort()).toEqual(
      SPECIES.map((s) => s.key).sort(),
    );
    STOPS.forEach((_, i) =>
      expect(CAST.filter((c) => c.stop === i)).toHaveLength(2),
    );
  });

  it('only ever walks forwards', () => {
    const z = Array.from({ length: 160 }, (_, i) => viewAt(-0.5 + i / 100).z);
    expect(z).toEqual([...z].sort((a, b) => a - b));
  });

  it('brings each pair into focus, whole and on screen, at its stop', () => {
    for (const who of CAST) {
      const view = viewAt(STOPS[who.stop].at);
      const at = place(who, view, wide);
      expect(at.d).toBeCloseTo(view.focus);
      expect(at.alpha).toBe(1);
      expect(at.y).toBeGreaterThan(-0.5);
      expect(Math.abs(at.x) + at.width / 2).toBeLessThan(wide / 2);
    }
  });

  it('shows one stop of captions at a time', () => {
    for (let p = 0; p <= 1; p += 0.005)
      expect(
        STOPS.filter((_, i) => captionAt(i, p) > 0.02).length,
      ).toBeLessThanOrEqual(1);
    expect(captionAt(3, 1)).toBe(1);
  });
});
