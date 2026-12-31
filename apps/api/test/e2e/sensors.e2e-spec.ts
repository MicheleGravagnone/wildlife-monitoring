import { useTestApp, bearer, PROVISIONING_TOKEN } from '../support/test-app.js';

describe('Sensor HTTP API', () => {
  const api = useTestApp();

  it('creates, retrieves, and lists a persisted record', async () => {
    const { cookie } = await api.createSession();
    const record = await api.createSensor();
    const lookup = await api
      .http()
      .get(`/api/v1/sensors/${record.id}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(lookup.body).toEqual(record);
    const list = await api
      .http()
      .get('/api/v1/sensors')
      .set('Cookie', cookie)
      .expect(200);
    // Newest first, so a record just created is on the first page
    expect(list.body).toMatchObject({ page: 1, pageSize: 50 });
    expect(list.body.items).toContainEqual(record);
    expect(new Date(record.createdAt).toISOString()).toBe(record.createdAt);
  });

  it('splits the list into pages', async () => {
    const { cookie } = await api.createSession();
    await api.createSensor();
    await api.createSensor();
    const page = async (number: number) =>
      (
        await api
          .http()
          .get('/api/v1/sensors')
          .query({ page: number, pageSize: 1 })
          .set('Cookie', cookie)
          .expect(200)
      ).body;

    const [first, second] = [await page(1), await page(2)];

    expect(first.items).toHaveLength(1);
    expect(second.items).toHaveLength(1);
    expect(second.items[0].id).not.toBe(first.items[0].id);
    expect(first.total).toBeGreaterThanOrEqual(2);
    await expect(page(first.total + 1)).resolves.toMatchObject({ items: [] });
  });

  it.each(['page=0', 'pageSize=201', 'name=Camera'])(
    'rejects the query %s',
    async (query) => {
      const { cookie } = await api.createSession();
      await api
        .http()
        .get(`/api/v1/sensors?${query}`)
        .set('Cookie', cookie)
        .expect(400);
    },
  );

  it('serves resources only under the versioned /api/v1 prefix', async () => {
    await api.http().get('/sensors').expect(404);
    await api.http().get('/api/sensors').expect(404);
  });

  it('rejects malformed IDs', async () => {
    const { cookie } = await api.createSession();
    await api
      .http()
      .get('/api/v1/sensors/invalid-id')
      .set('Cookie', cookie)
      .expect(400);
  });

  it('returns 404 for missing records', async () => {
    const { cookie } = await api.createSession();
    await api
      .http()
      .get('/api/v1/sensors/00000000-0000-4000-8000-000000000000')
      .set('Cookie', cookie)
      .expect(404);
  });

  it('rejects duplicate device IDs', async () => {
    const dto = api.newSensorInput();
    await api
      .http()
      .post('/api/v1/sensors')
      .set('Authorization', bearer(PROVISIONING_TOKEN))
      .send(dto)
      .expect(201);
    await api
      .http()
      .post('/api/v1/sensors')
      .set('Authorization', bearer(PROVISIONING_TOKEN))
      .send(dto)
      .expect(409);
  });

  it.each([
    ['missing fields', {}],
    ['empty device ID', { deviceId: '', name: 'Camera' }],
    ['short name', { deviceId: 'invalid-camera', name: 'A' }],
    [
      'extra fields',
      { deviceId: 'invalid-camera', name: 'Camera', extra: true },
    ],
  ])('rejects %s', async (_label, payload) => {
    await api
      .http()
      .post('/api/v1/sensors')
      .set('Authorization', bearer(PROVISIONING_TOKEN))
      .send(payload)
      .expect(400);
  });
});
