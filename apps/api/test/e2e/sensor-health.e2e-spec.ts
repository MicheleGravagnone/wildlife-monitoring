import { useTestApp, bearer, INGESTION_TOKEN } from '../support/test-app.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import type { SensorHealthView } from '../../src/sensors/sensor-health-views.js';

describe('Sensor health HTTP API', () => {
  const api = useTestApp();

  const send = (deviceId: string, batteryPercent: number) =>
    api
      .http()
      .post('/api/v1/heartbeats')
      .set('Authorization', bearer(INGESTION_TOKEN))
      .send({
        deviceId,
        sentAt: new Date().toISOString(),
        batteryPercent,
        batteryVoltage: 3.9,
        firmwareVersion: '2.4.1',
        uptimeSeconds: 3600,
        powerSource: 'solar',
      })
      .expect(204);

  /** The test database is shared, so only the given sensors are kept */
  async function list(ids: string[], query: object = {}) {
    const { cookie } = await api.createSession();
    const response = await api
      .http()
      .get('/api/v1/sensors/health')
      .query(query)
      .set('Cookie', cookie)
      .expect(200);
    return (response.body.items as SensorHealthView[]).filter((item) =>
      ids.includes(item.sensor.id),
    );
  }

  it('reports each sensor, unhealthy first', async () => {
    const online = await api.createSensor();
    const low = await api.createSensor();
    const silent = await api.createSensor();
    const never = await api.createSensor();
    const deployment = await api.createDeployment(online.id);
    await send(online.deviceId, 80);
    await send(low.deviceId, 10);
    await send(silent.deviceId, 80);
    // Older than the 25 hours of history that are loaded
    await api.get(PrismaService).heartbeat.updateMany({
      where: { sensorId: silent.id },
      data: { receivedAt: new Date(Date.now() - 48 * 3_600_000) },
    });
    await api
      .http()
      .post('/api/v1/detections')
      .set('Authorization', bearer(INGESTION_TOKEN))
      .send({
        eventId: crypto.randomUUID(),
        deploymentId: deployment.id,
        capturedAt: new Date().toISOString(),
        classificationStatus: 'NO_ANIMAL',
        speciesLabel: null,
        confidence: null,
        modelVersion: 'test-v1',
        classifiedAt: new Date().toISOString(),
      })
      .expect(201);

    const items = await list([online.id, low.id, silent.id, never.id]);

    expect(items.map((item) => [item.sensor.id, item.status])).toStrictEqual([
      [silent.id, 'offline'],
      [low.id, 'attention'],
      [never.id, 'unknown'],
      [online.id, 'online'],
    ]);
    expect(items[3]).toMatchObject({
      sensor: online,
      deployment,
      alerts: [],
      capturesToday: 1,
      lastHeartbeat: { batteryPercent: 80, powerSource: 'solar', rssi: null },
    });
    expect(Object.keys(items[3]!.lastHeartbeat!)).not.toContain('sensorId');
    expect(items[2]).toMatchObject({
      deployment: null,
      lastHeartbeat: null,
      capturesToday: 0,
    });
    expect(items[1]!.alerts.map((a) => a.code)).toStrictEqual(['LOW_BATTERY']);
  });

  it('filters by one or more statuses', async () => {
    const never = await api.createSensor();
    const online = await api.createSensor();
    await send(online.deviceId, 80);
    const ids = [never.id, online.id];
    const found = async (status: string | string[]) =>
      (await list(ids, { status })).map((item) => item.sensor.id);

    expect(await found('online')).toStrictEqual([online.id]);
    expect(await found(['online', 'unknown'])).toStrictEqual(ids);
  });

  it('rejects an unknown status or parameter', async () => {
    const { cookie } = await api.createSession();
    const get = (query: object) =>
      api
        .http()
        .get('/api/v1/sensors/health')
        .query(query)
        .set('Cookie', cookie);

    await get({ status: 'broken' }).expect(400);
    await get({ page: 1 }).expect(400);
  });

  const detail = (id: string, cookie: string) =>
    api.http().get(`/api/v1/sensors/${id}/health`).set('Cookie', cookie);

  it('adds the battery series for one sensor', async () => {
    const sensor = await api.createSensor();
    const other = await api.createSensor();
    await send(sensor.deviceId, 70);
    await send(other.deviceId, 10);
    const { cookie } = await api.createSession();

    const { body } = await detail(sensor.id, cookie).expect(200);

    expect(body).toMatchObject({
      sensor,
      status: 'online',
      lastHeartbeat: { batteryPercent: 70 },
    });
    expect(body.batterySeries).toStrictEqual([
      ...Array.from({ length: 24 }, () => null),
      70,
    ]);
  });

  it('shows a sensor that has never reported', async () => {
    const sensor = await api.createSensor();
    const { cookie } = await api.createSession();

    const { body } = await detail(sensor.id, cookie).expect(200);

    expect(body).toMatchObject({
      status: 'unknown',
      deployment: null,
      lastHeartbeat: null,
    });
    expect(body.batterySeries).toStrictEqual(
      Array.from({ length: 25 }, () => null),
    );
  });

  it('returns 404 for a missing sensor and 400 for a bad ID', async () => {
    const { cookie } = await api.createSession();

    await detail('00000000-0000-4000-8000-000000000000', cookie).expect(404);
    await detail('invalid-id', cookie).expect(400);
  });

  it('requires a session', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    await api.http().get('/api/v1/sensors/health').expect(401);
    await api.http().get(`/api/v1/sensors/${id}/health`).expect(401);
  });
});
