import { createHeartbeatSchema } from './create-heartbeat.dto.js';

const required = {
  deviceId: 'esp32-001',
  sentAt: '2027-01-01T12:00:00Z',
  batteryPercent: 80,
  batteryVoltage: 3.9,
  firmwareVersion: '2.4.1',
  uptimeSeconds: 3600,
  powerSource: 'solar',
};

const accepts = (change: object) =>
  createHeartbeatSchema.safeParse({ ...required, ...change }).success;

describe('createHeartbeatSchema', () => {
  it('accepts only the required fields and defaults the retries to 0', () => {
    expect(createHeartbeatSchema.parse(required).uploadRetries24h).toBe(0);
  });

  it('accepts null for the optional readings', () => {
    expect(
      accepts({ rssi: null, temperatureC: null, storageUsedPercent: null }),
    ).toBe(true);
  });

  it.each([
    { batteryPercent: 101 },
    { storageUsedPercent: -1 },
    { rssi: -70.5 },
    { uptimeSeconds: 2_147_483_648 },
    { powerSource: 'mains' },
    { sentAt: 'yesterday' },
    { deviceId: '' },
    { extra: true },
  ])('rejects %o', (change) => {
    expect(accepts(change)).toBe(false);
  });
});
