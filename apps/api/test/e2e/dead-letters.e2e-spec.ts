import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { useTestApp } from '../support/test-app.js';

describe('Dead letter HTTP API', () => {
  const api = useTestApp();
  const created: string[] = [];

  afterEach(async () => {
    await api
      .get(PrismaService)
      .deadLetter.deleteMany({ where: { id: { in: created } } });
    created.length = 0;
  });

  async function storeDeadLetter(data: {
    deadLetteredAt: string;
    deploymentId?: string | null;
  }) {
    const row = await api.get(PrismaService).deadLetter.create({
      data: {
        queue: 'captures.raw.dlq',
        fingerprint: randomUUID(),
        deadLetteredAt: data.deadLetteredAt,
        deploymentId: data.deploymentId ?? null,
        reason: 'rejected',
        attempts: 1,
        payload: '{not json',
      },
    });
    created.push(row.id);
    return row;
  }

  it('requires a session', async () => {
    await api.http().get('/api/v1/system/dead-letters').expect(401);
  });

  it('lists newest first, resolves the device id and hides the payload', async () => {
    const { cookie } = await api.createSession();
    const deployment = await api.createDeployment();
    const sensor = await api
      .http()
      .get(`/api/v1/sensors/${deployment.sensorId}`)
      .set('Cookie', cookie)
      .expect(200);
    const older = await storeDeadLetter({
      deadLetteredAt: '2026-12-01T10:00:00.000Z',
      deploymentId: deployment.id,
    });
    const newer = await storeDeadLetter({
      deadLetteredAt: '2026-12-02T10:00:00.000Z',
    });

    const response = await api
      .http()
      .get('/api/v1/system/dead-letters?pageSize=500')
      .set('Cookie', cookie)
      .expect(200);

    const ids = response.body.items.map((item: { id: string }) => item.id);
    expect(ids.indexOf(newer.id)).toBeLessThan(ids.indexOf(older.id));
    const item = response.body.items.find(
      (i: { id: string }) => i.id === older.id,
    );
    expect(item).toMatchObject({
      queue: 'captures.raw.dlq',
      deviceId: sensor.body.deviceId,
      reason: 'rejected',
      attempts: 1,
    });
    expect(item).not.toHaveProperty('payload');
    expect(item).not.toHaveProperty('deploymentId');
    expect(response.body.total).toBeGreaterThanOrEqual(2);
  });

  it('is never stored by shared caches', async () => {
    const { cookie } = await api.createSession();
    const response = await api
      .http()
      .get('/api/v1/system/dead-letters')
      .set('Cookie', cookie)
      .expect(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.headers['vary']).toContain('Cookie');
  });

  it('rejects an invalid page size', async () => {
    const { cookie } = await api.createSession();
    await api
      .http()
      .get('/api/v1/system/dead-letters?pageSize=0')
      .set('Cookie', cookie)
      .expect(400);
  });
});
