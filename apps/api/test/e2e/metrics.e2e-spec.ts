import { useTestApp } from '../support/test-app.js';

describe('Metrics HTTP API', () => {
  const api = useTestApp();

  it('serves Prometheus text including recorded request stats', async () => {
    await api.http().get('/api/v1/health').expect(200);

    const response = await api.http().get('/metrics').expect(200);

    expect(response.headers['content-type']).toMatch(/^text\/plain/);
    expect(response.text).toContain('http_requests_total');
    expect(response.text).toContain(
      'http_requests_total{method="GET",route="/api/v1/health",status_code="200"} 1',
    );
  });

  it('does not count scrapes of /metrics itself', async () => {
    await api.http().get('/metrics').expect(200);
    const response = await api.http().get('/metrics').expect(200);
    expect(response.text).not.toContain('route="/metrics"');
  });

  it('labels unmatched routes without leaking the requested URL', async () => {
    await api.http().get('/api/v1/does-not-exist').expect(404);
    const response = await api.http().get('/metrics').expect(200);
    expect(response.text).toContain('route="unmatched"');
    expect(response.text).not.toContain('does-not-exist');
  });
});
