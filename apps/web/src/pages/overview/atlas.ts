import type { ParkStats } from '../../api/types';
import { PARKS, type Park } from '../../lib/parks';

/** Which side of its dot a park's name sits on, chosen so neighbours on the
 * city map don't print over each other. */
export type LabelSide = 'left' | 'right' | 'top' | 'bottom';

const SIDES: Record<string, LabelSide> = {
  lag: 'left',
  art: 'right',
  jul: 'left',
  hel: 'right',
  sta: 'left',
  zdr: 'top',
  bot: 'left',
  pon: 'bottom',
  zro: 'bottom',
  maj: 'right',
};

export const labelSide = (p: Pick<Park, 'slug'>): LabelSide =>
  SIDES[p.slug] ?? 'right';

export interface AtlasPark {
  park: Park;
  stats: ParkStats | undefined;
  sightings: number;
  /** Share of the busiest park, 0..1: drives heat, dot size and list bars. */
  share: number;
}

/** Every park, busiest first (ties keep the reference order). */
export function rankParks(stats: ParkStats[] | undefined): AtlasPark[] {
  const of = (name: string) => stats?.find((s) => s.parkName === name);
  const max = Math.max(1, ...PARKS.map((p) => of(p.name)?.sightings ?? 0));
  return PARKS.map((park) => {
    const s = of(park.name);
    const sightings = s?.sightings ?? 0;
    return { park, stats: s, sightings, share: sightings / max };
  }).sort((a, b) => b.sightings - a.sightings);
}

/** One weighted point per park, for MapLibre's heatmap layer. Park centres
 * come from static reference data: the public API never sends coordinates. */
export function heatData(parks: AtlasPark[]) {
  return {
    type: 'FeatureCollection' as const,
    features: parks.map(({ park, share }) => ({
      type: 'Feature' as const,
      properties: { w: share },
      geometry: {
        type: 'Point' as const,
        coordinates: [park.lon, park.lat],
      },
    })),
  };
}

export const sightingsText = (n: number) =>
  n === 1 ? '1 sighting' : `${n} sightings`;
