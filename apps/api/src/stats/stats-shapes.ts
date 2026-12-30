/** Turns the grouped database rows into the response shapes. No I/O here */

export type SpeciesHourRow = {
  speciesLabel: string;
  parkName: string;
  hour: number;
  sightings: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
};

export type ParkSpeciesRow = {
  parkName: string;
  speciesLabel: string;
  sightings: number;
  lastSeenAt: Date;
};

export type SpeciesStats = {
  speciesLabel: string;
  sightings: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
  topPark: string;
  hourly: number[];
};

export type ParkStats = {
  parkName: string;
  sightings: number;
  species: { speciesLabel: string; sightings: number }[];
  lastSightingAt: Date | null;
  lastSpeciesLabel: string | null;
};

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) group.push(row);
    else groups.set(key(row), [row]);
  }
  return groups;
}

const byName = (a: string, b: string) => a.localeCompare(b, 'pl');

/** Most sightings first, ties by name, so the order never changes by chance */
const bySightings = (
  a: { speciesLabel: string; sightings: number },
  b: { speciesLabel: string; sightings: number },
) => b.sightings - a.sightings || byName(a.speciesLabel, b.speciesLabel);

/** All 24 hours, including the empty ones */
export function hourBuckets(rows: { hour: number; sightings: number }[]) {
  const counts = Array.from({ length: 24 }, () => 0);
  for (const { hour, sightings } of rows) counts[hour]! += sightings;
  return counts;
}

export function toSpeciesStats(rows: SpeciesHourRow[]): SpeciesStats[] {
  return [...groupBy(rows, (row) => row.speciesLabel)]
    .map(([speciesLabel, group]) => {
      const parks = new Map<string, number>();
      for (const row of group) {
        parks.set(row.parkName, (parks.get(row.parkName) ?? 0) + row.sightings);
      }
      const [topPark] = [...parks].sort(
        (a, b) => b[1] - a[1] || byName(a[0], b[0]),
      )[0]!;
      return {
        speciesLabel,
        sightings: group.reduce((sum, row) => sum + row.sightings, 0),
        firstSeenAt: new Date(
          Math.min(...group.map((row) => row.firstSeenAt.getTime())),
        ),
        lastSeenAt: new Date(
          Math.max(...group.map((row) => row.lastSeenAt.getTime())),
        ),
        topPark,
        hourly: hourBuckets(group),
      };
    })
    .sort(bySightings);
}

/** One entry for every name in `parkNames`, with or without sightings */
export function toParkStats(
  parkNames: string[],
  rows: ParkSpeciesRow[],
): ParkStats[] {
  const groups = groupBy(rows, (row) => row.parkName);
  return [...parkNames].sort(byName).map((parkName) => {
    const group = groups.get(parkName) ?? [];
    const latest = group.toSorted(
      (a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime(),
    )[0];
    return {
      parkName,
      sightings: group.reduce((sum, row) => sum + row.sightings, 0),
      species: group
        .map(({ speciesLabel, sightings }) => ({ speciesLabel, sightings }))
        .sort(bySightings),
      lastSightingAt: latest?.lastSeenAt ?? null,
      lastSpeciesLabel: latest?.speciesLabel ?? null,
    };
  });
}

/**
 * The last `days` calendar dates in `tz` as `YYYY-MM-DD`, oldest first, ending
 * today. It steps over dates, not 24-hour spans, so a clock change cannot skip
 * or repeat a day
 */
export function lastDates(now: Date, days: number, tz: string): string[] {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  const today = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
  );
  return Array.from({ length: days }, (_, index) =>
    new Date(today - (days - 1 - index) * 86_400_000)
      .toISOString()
      .slice(0, 10),
  );
}
