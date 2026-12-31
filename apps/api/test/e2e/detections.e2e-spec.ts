import { detectionInput } from '../support/fixtures.js';
import { randomUUID } from 'node:crypto';
import { useTestApp, bearer, INGESTION_TOKEN } from '../support/test-app.js';

describe('Detection HTTP API', () => {
  const api = useTestApp();

  const unclassified = (classificationStatus: 'UNKNOWN' | 'NO_ANIMAL') =>
    ({ classificationStatus, speciesLabel: null, confidence: null }) as const;

  /** One detection of each status, the identified one with an image */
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

    // toStrictEqual on the whole body: any extra key fails the test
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

  /** A detection captured at `capturedAt`, classified a second later */
  const captured = (capturedAt: string, extra = {}) =>
    api.createDetection({
      capturedAt,
      classifiedAt: new Date(Date.parse(capturedAt) + 1000).toISOString(),
      ...extra,
    });
  const listAs = async (cookie: string | undefined, query: string) => {
    const req = api.http().get(`/api/v1/detections?${query}`);
    return (cookie ? req.set('Cookie', cookie) : req).expect(200);
  };
  const idsOf = (res: { body: { items: { id: string }[] } }) =>
    res.body.items.map((item) => item.id);

  it('filters by species, text, park and time range, with a matching total', async () => {
    const fox = await captured('2026-11-02T08:00:00.000Z');
    const deer = await captured('2026-11-03T08:00:00.000Z', {
      speciesLabel: 'Roe deer',
    });

    const species = await listAs(undefined, 'species=Roe deer');
    expect(idsOf(species)).toStrictEqual([deer.id]);
    expect(species.body.total).toBe(1);

    const both = await listAs(undefined, 'species=Roe deer&species=Red fox');
    expect(both.body.total).toBe(2);

    expect(idsOf(await listAs(undefined, 'q=FOX'))).toStrictEqual([fox.id]);
    expect((await listAs(undefined, 'parkName=Test park')).body.total).toBe(2);
    expect((await listAs(undefined, 'parkName=Elsewhere')).body.total).toBe(0);

    // `from` is inclusive and `to` is exclusive
    const from = await listAs(undefined, 'from=2026-11-03T08:00:00.000Z');
    expect(idsOf(from)).toStrictEqual([deer.id]);
    const to = await listAs(undefined, 'to=2026-11-03T08:00:00.000Z');
    expect(idsOf(to)).toStrictEqual([fox.id]);
  });

  it('keeps staff-only filters away from visitors', async () => {
    const { unknown } = await createOneOfEach();
    const { cookie } = await api.createSession();

    const asVisitor = await listAs(undefined, 'classificationStatus=UNKNOWN');
    expect(asVisitor.body.total).toBe(1);
    expect(idsOf(asVisitor)).not.toContain(unknown.id);

    const asStaff = await listAs(cookie, 'classificationStatus=UNKNOWN');
    expect(idsOf(asStaff)).toStrictEqual([unknown.id]);
    expect(asStaff.body.total).toBe(1);

    expect((await listAs(cookie, 'minConfidence=0.5')).body.total).toBe(1);
    expect(
      (await listAs(cookie, `deploymentId=${unknown.deploymentId}`)).body.total,
    ).toBe(1);
  });

  it('sorts, with the unclassified last when sorting by confidence', async () => {
    const first = await captured('2026-11-02T08:00:00.000Z', {
      confidence: 0.6,
    });
    const second = await captured('2026-11-03T08:00:00.000Z', {
      confidence: 0.9,
      speciesLabel: 'Badger',
    });
    const blank = await captured(
      '2026-11-04T08:00:00.000Z',
      unclassified('UNKNOWN'),
    );
    const { cookie } = await api.createSession();

    expect(idsOf(await listAs(cookie, 'sort=newest'))).toStrictEqual([
      blank.id,
      second.id,
      first.id,
    ]);
    expect(idsOf(await listAs(cookie, 'sort=oldest'))).toStrictEqual([
      first.id,
      second.id,
      blank.id,
    ]);
    expect(idsOf(await listAs(cookie, 'sort=confidence'))).toStrictEqual([
      second.id,
      first.id,
      blank.id,
    ]);
    expect(idsOf(await listAs(cookie, 'sort=species'))).toStrictEqual([
      second.id,
      first.id,
      blank.id,
    ]);
    // A visitor cannot sort by a value they cannot see
    expect(idsOf(await listAs(undefined, 'sort=confidence'))).toStrictEqual([
      second.id,
      first.id,
    ]);
  });

  it('filters by time of day', async () => {
    const dawn = await captured('2026-11-02T05:30:00.000Z');
    const day = await captured('2026-11-02T08:00:00.000Z');
    const night = await captured('2026-11-02T23:00:00.000Z');

    expect(idsOf(await listAs(undefined, 'timeOfDay=night'))).toStrictEqual([
      night.id,
    ]);
    expect(idsOf(await listAs(undefined, 'timeOfDay=day'))).toStrictEqual([
      day.id,
    ]);
    const several = await listAs(undefined, 'timeOfDay=night&timeOfDay=dawn');
    expect(idsOf(several)).toStrictEqual([night.id, dawn.id]);
    expect(several.body.total).toBe(2);

    // With an explicit range the stored span is not needed
    const ranged = await listAs(
      undefined,
      'timeOfDay=day&from=2026-11-02T00:00:00.000Z&to=2026-11-03T00:00:00.000Z',
    );
    expect(idsOf(ranged)).toStrictEqual([day.id]);
  });

  it('returns 400 for unknown parameters, bad values and an inverted range', async () => {
    for (const query of [
      'specis=fox',
      'timeOfDay=noon',
      'sort=random',
      'minConfidence=2',
      'from=yesterday',
      'from=2026-11-03T00:00:00.000Z&to=2026-11-02T00:00:00.000Z',
    ]) {
      await api.http().get(`/api/v1/detections?${query}`).expect(400);
    }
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

  it('returns 422 for a capture older than its deployment', async () => {
    const { deploymentId } = await api.createDetection();
    await api
      .http()
      .post('/api/v1/detections')
      .set('Authorization', bearer(INGESTION_TOKEN))
      .send({
        ...detectionInput,
        eventId: randomUUID(),
        deploymentId,
        capturedAt: '2020-01-01T00:00:00.000Z',
      })
      .expect(422);
  });
});
