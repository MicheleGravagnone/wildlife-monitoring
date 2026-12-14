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
    expect(list.body).toContainEqual(record);
    expect(new Date(record.createdAt).toISOString()).toBe(record.createdAt);
  });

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
