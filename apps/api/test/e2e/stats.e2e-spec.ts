import { randomUUID } from 'node:crypto';
import { useTestApp } from '../support/test-app.js';

describe('Statistics HTTP API', () => {
  const api = useTestApp();

  // A species nothing else uses, so other rows in the database cannot interfere
  const newSpecies = () => `e2e-species-${randomUUID()}`;

  const get = async (path: string, query: Record<string, string | string[]>) =>
    (await api.http().get(`/api/v1/stats/${path}`).query(query).expect(200))
      .body;

  async function seed(species: string) {
    // 23:30 UTC on 1 November is 00:30 on 2 November in Warsaw
    for (const capturedAt of [
      '2026-11-01T23:30:00.000Z',
      '2026-11-02T08:00:00.000Z',
    ]) {
      await api.createDetection({
        speciesLabel: species,
        capturedAt,
        classifiedAt: '2026-11-03T00:00:00.000Z',
      });
    }
  }

  const hoursWithSightings = (buckets: { hour: number; sightings: number }[]) =>
    buckets.filter((bucket) => bucket.sightings > 0);

  it('buckets hours on the Warsaw clock unless told otherwise', async () => {
    const species = newSpecies();
    await seed(species);

    const warsaw = await get('hourly-activity', { species });
    const utc = await get('hourly-activity', { species, tz: 'UTC' });

    expect(warsaw.tz).toBe('Europe/Warsaw');
    expect(warsaw.buckets).toHaveLength(24);
    expect(hoursWithSightings(warsaw.buckets)).toStrictEqual([
      { hour: 0, sightings: 1 },
      { hour: 9, sightings: 1 },
    ]);
    expect(hoursWithSightings(utc.buckets)).toStrictEqual([
      { hour: 8, sightings: 1 },
      { hour: 23, sightings: 1 },
    ]);
  });

  it('treats `from` as inclusive and `to` as exclusive', async () => {
    const species = newSpecies();
    await seed(species);

    const body = await get('hourly-activity', {
      species,
      tz: 'UTC',
      from: '2026-11-01T23:30:00.000Z',
      to: '2026-11-02T08:00:00.000Z',
    });

    expect(hoursWithSightings(body.buckets)).toStrictEqual([
      { hour: 23, sightings: 1 },
    ]);
  });

  it('summarises each species and park', async () => {
    const species = newSpecies();
    await seed(species);

    const { items } = await get('species', { parkName: 'Test park' });
    const parks = await get('parks', { species });

    const stats = items.find(
      (item: { speciesLabel: string }) => item.speciesLabel === species,
    );
    expect(stats).toMatchObject({
      sightings: 2,
      firstSeenAt: '2026-11-01T23:30:00.000Z',
      lastSeenAt: '2026-11-02T08:00:00.000Z',
      topPark: 'Test park',
    });
    expect(
      parks.items.find(
        (park: { parkName: string }) => park.parkName === 'Test park',
      ),
    ).toStrictEqual({
      parkName: 'Test park',
      sightings: 2,
      species: [{ speciesLabel: species, sightings: 2 }],
      lastSightingAt: '2026-11-02T08:00:00.000Z',
      lastSpeciesLabel: species,
    });
  });

  it('counts only identified detections in the summary', async () => {
    // A window no other test writes to
    const range = {
      from: '2041-03-01T00:00:00.000Z',
      to: '2041-03-02T00:00:00.000Z',
    };
    const times = {
      capturedAt: '2041-03-01T10:00:00.000Z',
      classifiedAt: '2041-03-01T10:00:01.000Z',
    };
    await api.createDetection({ ...times, speciesLabel: newSpecies() });
    await api.createDetection({
      ...times,
      classificationStatus: 'NO_ANIMAL',
      speciesLabel: null,
      confidence: null,
    });

    const body = await get('summary', range);

    expect(body).toMatchObject({
      sightings: 1,
      species: 1,
      lastSightingAt: times.capturedAt,
    });
    expect(body.parks).toBeGreaterThanOrEqual(1);
    expect(body.activeDeployments).toBeGreaterThanOrEqual(2);
  });

  it('returns every day up to today, including empty ones', async () => {
    const species = newSpecies();
    const now = new Date().toISOString();
    await api.createDetection({
      speciesLabel: species,
      capturedAt: now,
      classifiedAt: now,
    });

    const body = await get('daily', { species, days: '3', tz: 'UTC' });

    expect(body.buckets).toHaveLength(3);
    expect(body.buckets.at(-1)).toStrictEqual({
      date: now.slice(0, 10),
      sightings: 1,
    });
    expect(body.buckets[0].sightings).toBe(0);
  });

  it.each(['summary?from=yesterday', 'daily?days=0', 'species?tz=Nowhere'])(
    'rejects %s',
    async (path) => {
      await api.http().get(`/api/v1/stats/${path}`).expect(400);
    },
  );
});
