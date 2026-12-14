import { randomUUID } from 'node:crypto';
import { useTestApp, bearer, INGESTION_TOKEN } from '../support/test-app.js';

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
