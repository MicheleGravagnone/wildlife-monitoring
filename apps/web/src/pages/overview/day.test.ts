import { describe, expect, it } from 'vitest';
import {
  alongDay,
  darkAt,
  darkOf,
  dayAt,
  glowAt,
  scrollFor,
  TAIL,
} from './day';

describe('a day over the map', () => {
  it('leaves the landed map alone, then runs once round from the present', () => {
    expect(dayAt(0, 17)).toEqual({ ui: 0, run: 0, hour: 17 });
    expect(dayAt(TAIL, 17)).toEqual({ ui: 1, run: 1, hour: 40 });
  });

  it('hands over gradually, with no step', () => {
    for (let s = 0; s < TAIL; s += 0.01)
      expect(dayAt(s + 0.01, 8).ui - dayAt(s, 8).ui).toBeLessThan(0.03);
  });

  it('never runs the time backwards as the page scrolls down', () => {
    let last = 0;
    for (let s = 0; s <= TAIL; s += 0.01) {
      expect(dayAt(s, 8).hour).toBeGreaterThanOrEqual(last);
      last = dayAt(s, 8).hour;
    }
  });

  it('scrolls to the hour that is asked for, wherever the day starts', () => {
    for (const first of [0, 8, 17, 23])
      for (let h = 0; h < 24; h++)
        expect(Math.round(dayAt(scrollFor(h, first), first).hour) % 24).toBe(h);
    expect(alongDay(17, 17)).toBe(0);
  });

  it('is dark at midnight and light at noon', () => {
    const june = Date.parse('2026-06-21T12:00:00Z');
    expect(darkAt(24, june)).toBe(1);
    expect(darkAt(12, june)).toBe(0);
    expect(darkOf({ from: 'night', to: 'night', t: 0 })).toBe(1);
    expect(darkOf({ from: 'day', to: 'dusk', t: 0 })).toBe(0);
  });

  it('glows by the count, easing between hours and over midnight', () => {
    const counts = Array.from({ length: 24 }, () => 0);
    counts[23] = 10;
    expect(glowAt(counts, 23, 10)).toBe(1);
    expect(glowAt(counts, 24, 10)).toBe(0);
    expect(glowAt(counts, 23.5, 10)).toBeGreaterThan(0);
    expect(glowAt(counts, 23.5, 10)).toBeLessThan(1);
    expect(glowAt(counts, 12, 0)).toBe(0);
  });
});
