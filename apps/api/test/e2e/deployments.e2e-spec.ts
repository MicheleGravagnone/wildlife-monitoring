import { useTestApp, bearer, PROVISIONING_TOKEN } from '../support/test-app.js';

describe('Deployment HTTP API', () => {
  const api = useTestApp();

  it('creates, retrieves, and lists a persisted record', async () => {
    const { cookie } = await api.createSession();
    const record = await api.createDeployment();
    const lookup = await api
      .http()
      .get(`/api/v1/deployments/${record.id}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(lookup.body).toEqual(record);
    const list = await api
      .http()
      .get('/api/v1/deployments')
      .set('Cookie', cookie)
      .expect(200);
    expect(list.body.items).toContainEqual(record);
    expect(new Date(record.createdAt).toISOString()).toBe(record.createdAt);
  });

  it('filters the list by sensor', async () => {
    const { cookie } = await api.createSession();
    const record = await api.createDeployment();
    await api.createDeployment();
    const list = (sensorId: string) =>
      api
        .http()
        .get('/api/v1/deployments')
        .query({ sensorId })
        .set('Cookie', cookie);

    const found = await list(record.sensorId).expect(200);

    expect(found.body).toEqual({
      items: [record],
      page: 1,
      pageSize: 50,
      total: 1,
    });
    await list('invalid-id').expect(400);
  });

  it('rejects malformed IDs', async () => {
    const { cookie } = await api.createSession();
    await api
      .http()
      .get('/api/v1/deployments/invalid-id')
      .set('Cookie', cookie)
      .expect(400);
  });

  it('returns 404 for missing records', async () => {
    const { cookie } = await api.createSession();
    await api
      .http()
      .get('/api/v1/deployments/00000000-0000-4000-8000-000000000000')
      .set('Cookie', cookie)
      .expect(404);
  });

  it('preserves an installation when its sensor moves', async () => {
    const { cookie } = await api.createSession();
    const sensor = await api.createSensor();
    const first = await api.createDeployment(sensor.id);
    const second = await api.createDeployment(sensor.id);
    expect(second.id).not.toBe(first.id);
    const lookup = await api
      .http()
      .get(`/api/v1/deployments/${first.id}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(lookup.body).toEqual(first);
  });

  it('returns 422 for a sensor that does not exist', async () => {
    const {
      id: _id,
      createdAt: _createdAt,
      ...input
    } = await api.createDeployment();
    await api
      .http()
      .post('/api/v1/deployments')
      .set('Authorization', bearer(PROVISIONING_TOKEN))
      .send({ ...input, sensorId: '00000000-0000-4000-8000-000000000000' })
      .expect(422);
  });

  it.each([
    ['invalid latitude', { latitude: 91 }],
    ['invalid longitude', { longitude: -181 }],
    ['invalid date', { installedAt: 'invalid' }],
    ['extra fields', { extra: true }],
  ])('rejects %s', async (_label, changes) => {
    const deployment = await api.createDeployment();
    const { id: _id, createdAt: _createdAt, ...input } = deployment;
    await api
      .http()
      .post('/api/v1/deployments')
      .set('Authorization', bearer(PROVISIONING_TOKEN))
      .send({ ...input, ...changes })
      .expect(400);
  });
});
