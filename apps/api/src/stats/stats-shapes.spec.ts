import {
  hourBuckets,
  lastDates,
  toParkStats,
  toSpeciesStats,
} from './stats-shapes.js';

const at = (iso: string) => new Date(iso);

describe('statistics shapes', () => {
  it('fills all 24 hours and adds rows of the same hour', () => {
    const buckets = hourBuckets([
      { hour: 0, sightings: 2 },
      { hour: 23, sightings: 1 },
      { hour: 0, sightings: 3 },
    ]);
    expect(buckets).toHaveLength(24);
    expect([buckets[0], buckets[1], buckets[23]]).toStrictEqual([5, 0, 1]);
  });

  it('merges a species across parks and hours, most sightings first', () => {
    const row = (
      speciesLabel: string,
      parkName: string,
      hour: number,
      sightings: number,
      day: number,
    ) => ({
      speciesLabel,
      parkName,
      hour,
      sightings,
      firstSeenAt: at(`2026-11-0${day}T08:00:00Z`),
      lastSeenAt: at(`2026-11-0${day}T09:00:00Z`),
    });

    const [fox, deer] = toSpeciesStats([
      row('Roe deer', 'A', 5, 1, 1),
      row('Red fox', 'A', 1, 2, 3),
      row('Red fox', 'B', 1, 2, 2),
      row('Red fox', 'B', 4, 1, 4),
    ]);

    expect(deer!.speciesLabel).toBe('Roe deer');
    expect(fox).toMatchObject({
      speciesLabel: 'Red fox',
      sightings: 5,
      topPark: 'B',
      firstSeenAt: at('2026-11-02T08:00:00Z'),
      lastSeenAt: at('2026-11-04T09:00:00Z'),
    });
    expect([fox!.hourly[1], fox!.hourly[4]]).toStrictEqual([4, 1]);
  });

  it('lists parks without sightings and names the latest species', () => {
    const items = toParkStats(
      ['Źródliska', 'Zdrowie'],
      [
        {
          parkName: 'Zdrowie',
          speciesLabel: 'Red fox',
          sightings: 3,
          lastSeenAt: at('2026-11-01T00:00:00Z'),
        },
        {
          parkName: 'Zdrowie',
          speciesLabel: 'Roe deer',
          sightings: 1,
          lastSeenAt: at('2026-11-02T00:00:00Z'),
        },
      ],
    );

    expect(items).toStrictEqual([
      {
        parkName: 'Zdrowie',
        sightings: 4,
        species: [
          { speciesLabel: 'Red fox', sightings: 3 },
          { speciesLabel: 'Roe deer', sightings: 1 },
        ],
        lastSightingAt: at('2026-11-02T00:00:00Z'),
        lastSpeciesLabel: 'Roe deer',
      },
      {
        parkName: 'Źródliska',
        sightings: 0,
        species: [],
        lastSightingAt: null,
        lastSpeciesLabel: null,
      },
    ]);
  });

  it('takes today from the time zone, not from UTC', () => {
    // 23:30 UTC is already the next day in Warsaw
    const now = at('2026-11-19T23:30:00Z');
    expect(lastDates(now, 2, 'Europe/Warsaw')).toStrictEqual([
      '2026-11-19',
      '2026-11-20',
    ]);
    expect(lastDates(now, 1, 'UTC')).toStrictEqual(['2026-11-19']);
  });

  it('keeps one entry per date across a clock change', () => {
    // Poland leaves summer time on 2026-10-25, which lasts 25 hours
    expect(
      lastDates(at('2026-10-25T23:30:00Z'), 3, 'Europe/Warsaw'),
    ).toStrictEqual(['2026-10-24', '2026-10-25', '2026-10-26']);
  });
});
