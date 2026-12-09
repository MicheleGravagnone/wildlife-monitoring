import { useTestApp } from '../support/test-app.js';

describe('Detection HTTP API', () => {
  const api = useTestApp();

  it('creates, retrieves, and lists a persisted record', async () => {
    const record = await api.createDetection();
    const lookup = await api
      .http()
      .get(`/api/v1/detections/${record.id}`)
      .expect(200);
    expect(lookup.body).toEqual(record);
    const list = await api
      .http()
      .get('/api/v1/detections?page=1&pageSize=10')
      .expect(200);
    expect(list.body.items).toContainEqual(record);
    expect(list.body).toMatchObject({ page: 1, pageSize: 10, total: 1 });
    expect(new Date(record.createdAt).toISOString()).toBe(record.createdAt);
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

  it('returns conflicts for repeated capture event IDs', async () => {
    const detection = await api.createDetection();
    const { id: _id, createdAt: _createdAt, ...input } = detection;
    await api.http().post('/api/v1/detections').send(input).expect(409);
  });
});
