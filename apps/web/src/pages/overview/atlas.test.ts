import { describe, expect, it } from 'vitest';
import type { ParkStats } from '../../api/types';
import { PARKS } from '../../lib/parks';
import { heatData, rankParks, sightingsText } from './atlas';

const stat = (parkName: string, sightings: number): ParkStats => ({
  parkName,
  sightings,
  species: [],
  lastSightingAt: null,
  lastSpeciesLabel: null,
});

describe('rankParks', () => {
  it('lists every park, busiest first, as a share of the busiest', () => {
    const ranked = rankParks([stat('Arturówek', 20), stat('Park Helenów', 40)]);
    expect(ranked).toHaveLength(PARKS.length);
    expect(ranked.slice(0, 2).map((p) => [p.park.name, p.share])).toEqual([
      ['Park Helenów', 1],
      ['Arturówek', 0.5],
    ]);
  });

  it('gives zero heat, not NaN, when nothing was seen', () => {
    expect(rankParks(undefined).every((p) => p.share === 0)).toBe(true);
  });
});

describe('heatData', () => {
  it('weights one point per park', () => {
    const { features } = heatData(rankParks([stat('Arturówek', 3)]));
    expect(features).toHaveLength(PARKS.length);
    expect(features[0].properties.w).toBe(1);
  });
});

describe('sightingsText', () => {
  it('handles the singular', () => {
    expect([sightingsText(1), sightingsText(0)]).toEqual([
      '1 sighting',
      '0 sightings',
    ]);
  });
});
