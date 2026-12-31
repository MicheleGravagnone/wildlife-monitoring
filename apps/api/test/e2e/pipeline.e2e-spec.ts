import { useTestApp } from '../support/test-app.js';

describe('Pipeline HTTP API', () => {
  const api = useTestApp();

  it('requires a session', async () => {
    await api.http().get('/api/v1/system/pipeline').expect(401);
  });

  it('reports stored detections and their latency', async () => {
    vi.stubEnv('PROMETHEUS_URL', '');
    const { cookie } = await api.createSession();
    const now = Date.now();
    await api.createDetection({
      capturedAt: new Date(now - 4000).toISOString(),
      classifiedAt: new Date(now).toISOString(),
      modelVersion: 'e2e-model',
    });

    const { body, headers } = await api
      .http()
      .get('/api/v1/system/pipeline')
      .set('Cookie', cookie)
      .expect(200);

    expect(headers['cache-control']).toContain('no-store');
    expect(body.components).toStrictEqual({
      database: 'up',
      broker: 'up',
      objectStorage: 'up',
    });
    expect(body.queues).toStrictEqual([]);
    expect(body.hourlyClassified).toHaveLength(24);
    expect(body.hourlyClassified.at(-1)).toBeGreaterThanOrEqual(1);
    expect(body.inferenceLatency.samples).toBeGreaterThanOrEqual(1);
    expect(body.inferenceLatency.p50).toEqual(expect.any(Number));
    expect(body.objectStorageBytes).toBe(2048);
    expect(body.modelVersion).toBe('e2e-model');
  });
});
