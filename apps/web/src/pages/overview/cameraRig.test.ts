import { describe, expect, it } from 'vitest';
import { arrivalShift, FACING, LEAD, poseAt, TURN_FROM } from './cameraRig';

describe('poseAt', () => {
  it('arrives lens first', () => {
    const p = poseAt(-1);
    expect([p.rise, p.live, p.away]).toEqual([0, 0, 0]);
    expect(Math.cos(p.yaw)).toBeCloseTo(1);
  });

  it('keeps its lens to the reader until it is well on screen', () => {
    for (let s = -1; s <= TURN_FROM; s += 0.05)
      expect(poseAt(s).yaw).toBeCloseTo(0);
    // Still arriving all the while, so nothing stands still.
    expect(poseAt(TURN_FROM).rise).toBeGreaterThan(poseAt(-1).rise);
  });

  it('then turns without a standstill on the way round', () => {
    for (let s = TURN_FROM; s < 0.24; s += 0.05)
      expect(poseAt(s + 0.05).yaw).toBeGreaterThan(poseAt(s).yaw);
  });

  it('glides to rest as the view sticks, with no jump either end', () => {
    // Screen position = the page's (-s) plus the shift: it must only rise.
    const at = (s: number) => -s + arrivalShift(s);
    for (let s = -1; s < -0.01; s += 0.01)
      expect(at(s + 0.01)).toBeLessThanOrEqual(at(s));
    expect([arrivalShift(-1), arrivalShift(0)]).toEqual([0, 0]);
    expect(at(-0.01)).toBeLessThan(0.001);
  });

  it('faces its screen to the reader, squarely, while it can be used', () => {
    const p = poseAt(FACING);
    expect([p.rise, p.zoom, p.live, p.away]).toEqual([1, 1, 1, 0]);
    expect(p.yaw).toBeCloseTo(Math.PI);
  });

  it('only lays the page over the screen while the camera is still', () => {
    for (let s = -1; s <= LEAD; s += 0.01) {
      const p = poseAt(s);
      if (p.live > 0) expect([p.zoom, p.away]).toEqual([1, 0]);
    }
  });

  it('is gone into the map, screen off, when the flight starts', () => {
    expect(poseAt(LEAD).away).toBe(1);
    expect(poseAt(LEAD).live).toBe(0);
  });
});
