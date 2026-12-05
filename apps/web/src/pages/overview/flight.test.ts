import { describe, expect, it } from 'vitest';
import { flightCamera, plantTrees, TAKE_OFF, WARM_STOPS } from './flight';

const home = { center: [19.46, 51.79] as [number, number], zoom: 11.4 };

describe('flightCamera', () => {
  it('starts tilted over the woods and lands flat on the city', () => {
    expect(flightCamera(0, home)).toEqual(TAKE_OFF);
    const end = flightCamera(1, home);
    expect([end.zoom, end.pitch, Math.abs(end.bearing)]).toEqual([11.4, 0, 0]);
    expect(end.center[0]).toBeCloseTo(home.center[0]);
    expect(end.center[1]).toBeCloseTo(home.center[1]);
  });
});

describe('WARM_STOPS', () => {
  it('runs from landed back to take-off, widest view first', () => {
    expect([...WARM_STOPS].sort((a, b) => b - a)).toEqual(WARM_STOPS);
    expect([WARM_STOPS[0], WARM_STOPS.at(-1)]).toEqual([0.84, 0]);
  });
});

describe('plantTrees', () => {
  const [x, y] = TAKE_OFF.center;
  const square = (s: number) => [
    [x - s, y - s],
    [x + s, y - s],
    [x + s, y + s],
    [x - s, y + s],
    [x - s, y - s],
  ];

  it('plants only inside woodland, and leaves its clearings empty', () => {
    const full = plantTrees([
      { type: 'Polygon', coordinates: [square(0.003)] },
    ]);
    const holed = plantTrees([
      { type: 'Polygon', coordinates: [square(0.003), square(0.0015)] },
    ]);
    expect(full.features.length).toBeGreaterThan(0);
    expect(holed.features.length).toBeLessThan(full.features.length);
    expect(plantTrees([]).features).toEqual([]);
  });
});
