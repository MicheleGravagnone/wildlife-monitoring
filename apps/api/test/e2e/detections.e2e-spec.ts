import { randomUUID } from 'node:crypto';
import { useTestApp, bearer, INGESTION_TOKEN } from '../support/test-app.js';

describe('Detection HTTP API', () => {
  const api = useTestApp();

  const unclassified = (classificationStatus: 'UNKNOWN' | 'NO_ANIMAL') =>
    ({ classificationStatus, speciesLabel: null, confidence: null }) as const;

  /** One detection of each status, the identified one with an image. */
  async function createOneOfEach() {
    return {
      identified: await api.createDetection({ imageKey: 'captures/a.jpg' }),
      unknown: await api.createDetection(unclassified('UNKNOWN')),
      noAnimal: await api.createDetection(unclassified('NO_ANIMAL')),
    };
  }

  const publicViewOf = (record: { id: string }) => ({
    id: record.id,
    capturedAt: '2026-11-02T08:00:00.000Z',
    speciesLabel: 'Red fox',
    parkName: 'Test park',
    timeOfDay: 'day',
  });

  it('shows visitors only identified detections, without private fields', async () => {
    const { identified } = await createOneOfEach();

    const list = await api.http().get('/api/v1/detections').expect(200);
    const lookup = await api
      .http()
      .get(`/api/v1/detections/${identified.id}`)
      .expect(200);

    // toStrictEqual on the whole body: any extra key fails the test.
    expect(list.body).toStrictEqual({
      items: [publicViewOf(identified)],
      page: 1,
      pageSize: 24,
      total: 1,
    });
    expect(lookup.body).toStrictEqual(publicViewOf(identified));
  });

  it.each(['unknown', 'noAnimal'] as const)(
    'hides an %s detection from visitors',
    async (status) => {
      const records = await createOneOfEach();
      await api
        .http()
        .get(`/api/v1/detections/${records[status].id}`)
        .expect(404);
    },
  );

  it('shows signed-in users every status with deployment details', async () => {
    const { identified, unknown, noAnimal } = await createOneOfEach();
    const { cookie } = await api.createSession();

    const list = await api
      .http()
      .get('/api/v1/detections')
      .set('Cookie', cookie)
      .expect(200);

    expect(list.body.total).toBe(3);
    const byId = new Map(
      list.body.items.map((item: { id: string }) => [item.id, item]),
    );
    for (const [record, hasImage] of [
      [identified, true],
      [unknown, false],
      [noAnimal, false],
    ] as const) {
      const { imageKey: _imageKey, captureId: _captureId, ...stored } = record;
      const expected = {
        ...stored,
        hasImage,
        latitude: 51.7592,
        longitude: 19.456,
        parkName: 'Test park',
        deploymentName: 'North trail',
        sensorId: expect.any(String),
        deviceId: expect.stringMatching(/^e2e-/),
        timeOfDay: 'day',
      };
      expect(byId.get(record.id)).toStrictEqual(expected);

      const lookup = await api
        .http()
        .get(`/api/v1/detections/${record.id}`)
        .set('Cookie', cookie)
        .expect(200);
      expect(lookup.body).toStrictEqual(byId.get(record.id));
    }
  });

  it('gives an invalid session the public view', async () => {
    const { identified } = await createOneOfEach();
    const lookup = await api
      .http()
      .get(`/api/v1/detections/${identified.id}`)
      .set('Cookie', 'wm_session=not-a-session')
      .expect(200);
    expect(lookup.body).toStrictEqual(publicViewOf(identified));
  });

  it.each([
    ['', 200],
    ['/00000000-0000-4000-8000-000000000000', 404],
  ])('forbids caching GET /detections%s', async (path, status) => {
    const response = await api
      .http()
      .get(`/api/v1/detections${path}`)
      .expect(status);
    expect(response.headers.vary).toContain('Cookie');
    expect(response.headers['cache-control']).toBe('private, no-store');
  });

  it('rejects malformed IDs', async () => {
    await api.http().get('/api/v1/detections/invalid-id').expect(400);
  });

  it('returns 404 for missing records', async () => {
    await api
      .http()
      .get('/api/v1/detections/00000000-0000-4000-8000-000000000000')
      .expect(404);
  });

  it('returns 400 for invalid pagination boundaries', async () => {
    await api.http().get('/api/v1/detections').expect(200);
    await api.http().get('/api/v1/detections?page=0').expect(400);
    await api.http().get('/api/v1/detections?page=5&pageSize=510').expect(400);
  });

  it('returns the existing record for an identical replay', async () => {
    const detection = await api.createDetection();
    const {
      id: _id,
      createdAt: _createdAt,
      captureId: _captureId,
      ...input
    } = detection;
    const replay = await api
      .http()
      .post('/api/v1/detections')
      .set('Authorization', bearer(INGESTION_TOKEN))
      .send(input)
      .expect(200);
    expect(replay.body).toEqual(detection);
  });

  it('returns a conflict when a replayed event ID carries a different payload', async () => {
    const detection = await api.createDetection();
    const {
      id: _id,
      createdAt: _createdAt,
      captureId: _captureId,
      ...input
    } = detection;
    await api
      .http()
      .post('/api/v1/detections')
      .set('Authorization', bearer(INGESTION_TOKEN))
      .send({ ...input, speciesLabel: 'Deer' })
      .expect(409);
  });

  it('returns 400 for a nonexistent deployment', async () => {
    const detection = await api.createDetection();
    const {
      id: _id,
      createdAt: _createdAt,
      captureId: _captureId,
      ...input
    } = detection;
    const response = await api
      .http()
      .post('/api/v1/detections')
      .set('Authorization', bearer(INGESTION_TOKEN))
      .send({
        ...input,
        eventId: randomUUID(),
        deploymentId: '00000000-0000-4000-8000-000000000000',
      })
      .expect(400);
    expect(response.body.message).toBe('Referenced deployment does not exist');
  });

  it('returns a signed URL for a detection image', async () => {
    const { cookie } = await api.createSession();
    const detection = await api.createDetection({ imageKey: 'captures/a.jpg' });
    await api
      .http()
      .get(`/api/v1/detections/${detection.id}/image`)
      .set('Cookie', cookie)
      .expect(200, {
        url: 'https://storage.test/captures/a.jpg',
        expiresAt: '2026-11-02T08:15:00.000Z',
      });
  });

  it.each([
    ['a signed URL', { imageKey: 'captures/a.jpg' }, 200],
    ['a missing image', {}, 404],
  ])('forbids caching %s', async (_name, overrides, status) => {
    const { cookie } = await api.createSession();
    const detection = await api.createDetection(overrides);

    const response = await api
      .http()
      .get(`/api/v1/detections/${detection.id}/image`)
      .set('Cookie', cookie)
      .expect(status);

    expect(response.headers.vary).toContain('Cookie');
    expect(response.headers['cache-control']).toBe('private, no-store');
  });

  it('returns 404 for a detection without an image', async () => {
    const { cookie } = await api.createSession();
    const detection = await api.createDetection();
    await api
      .http()
      .get(`/api/v1/detections/${detection.id}/image`)
      .set('Cookie', cookie)
      .expect(404);
  });

  it.each([
    [randomUUID(), 404],
    ['not-a-uuid', 400],
  ])('rejects an image request for %s', async (id, status) => {
    const { cookie } = await api.createSession();
    await api
      .http()
      .get(`/api/v1/detections/${id}/image`)
      .set('Cookie', cookie)
      .expect(status);
  });
});
