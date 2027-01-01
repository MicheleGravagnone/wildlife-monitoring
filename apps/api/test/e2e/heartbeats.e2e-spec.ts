import {
  useTestApp,
  bearer,
  INGESTION_TOKEN,
  PROVISIONING_TOKEN,
} from '../support/test-app.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';

describe('Heartbeat HTTP API', () => {
  const api = useTestApp();

  const heartbeat = (deviceId: string) => ({
    deviceId,
    sentAt: '2026-11-02T08:00:00.000Z',
    batteryPercent: 80,
    batteryVoltage: 3.9,
    rssi: -60,
    firmwareVersion: '2.4.1',
    uptimeSeconds: 3600,
    powerSource: 'solar',
  });

  const post = (body: object, token = INGESTION_TOKEN) =>
    api
      .http()
      .post('/api/v1/heartbeats')
      .set('Authorization', bearer(token))
      .send(body);

  it('stores a reading against the sensor with that deviceId', async () => {
    const sensor = await api.createSensor();

    await post(heartbeat(sensor.deviceId)).expect(204);

    const stored = await api
      .get(PrismaService)
      .heartbeat.findMany({ where: { sensorId: sensor.id } });
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      batteryPercent: 80,
      rssi: -60,
      temperatureC: null,
      powerSource: 'SOLAR',
      uploadRetries24h: 0,
    });
    expect(stored[0]!.receivedAt.getTime()).toBeGreaterThan(
      stored[0]!.sentAt.getTime(),
    );
  });

  it('returns 422 for an unknown deviceId', async () => {
    await post(heartbeat('no-such-device')).expect(422);
  });

  it('returns 400 for an invalid reading', async () => {
    const sensor = await api.createSensor();
    await post({
      ...heartbeat(sensor.deviceId),
      batteryPercent: 101,
    }).expect(400);
  });

  it('accepts only the ingestion token', async () => {
    const body = heartbeat('no-such-device');
    await api.http().post('/api/v1/heartbeats').send(body).expect(401);
    await post(body, PROVISIONING_TOKEN).expect(401);
  });
});
