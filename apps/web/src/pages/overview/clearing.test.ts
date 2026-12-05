import { describe, expect, it } from 'vitest';
import type { SpeciesStats } from '../../api/types';
import { SPECIES } from '../../lib/species';
import { fieldNotes } from './clearing';

const stat = (speciesLabel: string, sightings: number): SpeciesStats => ({
  speciesLabel,
  sightings,
  firstSeenAt: '2026-12-01T00:00:00Z',
  lastSeenAt: '2026-12-05T00:00:00Z',
  topPark: 'Arturówek',
  hourly: Array.from({ length: 24 }, (_, h) => (h === 5 ? sightings : 0)),
});

const note = (notes: ReturnType<typeof fieldNotes>, label: string) =>
  notes.find((n) => n.species.label === label)!;

describe('fieldNotes', () => {
  it('always lists every species, ranked by sightings', () => {
    const notes = fieldNotes([stat('Wild boar', 3), stat('Red fox', 9)], false);
    expect(notes).toHaveLength(SPECIES.length);
    expect(note(notes, 'Red fox').rank).toBe(1);
    expect(note(notes, 'Wild boar').rank).toBe(2);
    expect(note(notes, 'Red fox').busiest).toBe(5);
  });

  it('says a missing species was not seen, without a rank or peak', () => {
    const hare = note(fieldNotes([], false), 'European hare');
    expect(hare).toMatchObject({
      sightings: 0,
      tag: 'not seen lately',
      rank: undefined,
      topPark: undefined,
      busiest: undefined,
    });
    expect(hare.hourly).toHaveLength(24);
  });

  it('shows no numbers when offline, even with cached stats', () => {
    const fox = note(fieldNotes([stat('Red fox', 9)], true), 'Red fox');
    expect(fox.sightings).toBeUndefined();
    expect(fox.rank).toBeUndefined();
    expect(fox.tag).toBe('no data');
  });

  it('shows no zeros while loading', () => {
    expect(note(fieldNotes(undefined, false), 'Red fox').tag).toBe('…');
  });
});
