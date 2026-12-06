import type { SpeciesStats } from '../../api/types';
import { SPECIES, type Activity, type Species } from '../../lib/species';

export const USUALLY: Record<Activity, string> = {
  day: 'Day',
  crep: 'Dawn and dusk',
  crepnoc: 'Dusk to night',
  noc: 'Night',
};

export interface FieldNote {
  species: Species;
  /** Undefined while loading and when offline: there is no number to show. */
  sightings: number | undefined;
  /** 1 = most seen. Undefined when there is nothing to rank. */
  rank: number | undefined;
  topPark: string | undefined;
  /** Always 24 entries. */
  hourly: number[];
  /** Hour with the most sightings, undefined when there are none. */
  busiest: number | undefined;
  /** The short text on the animal's name tag. */
  tag: string;
}

/**
 * One field note per species, in SPECIES order, whether or not the API
 * mentioned it. A species the API leaves out was not seen in the period.
 */
export function fieldNotes(
  stats: SpeciesStats[] | undefined,
  offline: boolean,
): FieldNote[] {
  const known = offline ? undefined : stats;
  const rows = SPECIES.map((species) => ({
    species,
    stat: known?.find((s) => s.speciesLabel === species.label),
  }));
  // sort() is stable, so equal counts keep the SPECIES order.
  const ranked = [...rows].sort(
    (a, b) => (b.stat?.sightings ?? 0) - (a.stat?.sightings ?? 0),
  );
  return rows.map((row) => {
    const sightings = known ? (row.stat?.sightings ?? 0) : undefined;
    const hourly = Array.from(
      { length: 24 },
      (_, h) => row.stat?.hourly[h] ?? 0,
    );
    const max = Math.max(...hourly);
    return {
      species: row.species,
      sightings,
      rank: sightings ? ranked.indexOf(row) + 1 : undefined,
      topPark: row.stat?.topPark || undefined,
      hourly,
      busiest: max > 0 ? hourly.indexOf(max) : undefined,
      tag: offline
        ? 'no data'
        : sightings === undefined
          ? '…'
          : sightings
            ? String(sightings)
            : 'not seen lately',
    };
  });
}
