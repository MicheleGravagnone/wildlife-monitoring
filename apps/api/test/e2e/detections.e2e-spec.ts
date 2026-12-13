import { randomUUID } from 'node:crypto';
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
      .send({ ...input, speciesLabel: 'Deer' })
      .expect(409);
  });

  it('returns 400 for a nonexistent deployment', async () => {
    const detection = await api.createDetection();
    const { id: _id, createdAt: _createdAt, ...input } = detection;
    await api
      .http()
      .post('/api/v1/detections')
      .send({
        ...input,
        eventId: randomUUID(),
        deploymentId: '00000000-0000-4000-8000-000000000000',
      })
      .expect(400);
  });
});
