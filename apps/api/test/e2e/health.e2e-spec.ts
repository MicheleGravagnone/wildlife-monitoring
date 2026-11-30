import { useTestApp } from '../support/test-app.js';

describe('Health HTTP API', () => {
  const api = useTestApp();

  it('reports the database as up, with no extra fields', async () => {
    const response = await api.http().get('/api/v1/health').expect(200);
    expect(response.body).toStrictEqual({
      status: 'ok',
      details: { database: { status: 'up' } },
    });
  });

  it('serves health only under the versioned /api/v1 prefix', async () => {
    await api.http().get('/health').expect(404);
    await api.http().get('/api/health').expect(404);
  });
});
