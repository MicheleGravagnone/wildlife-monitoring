import { batterySeries, deriveHealth, type Reading } from './sensor-health.js';

const now = new Date('2027-01-02T12:00:00.000Z');
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
const reading = (
  minutesAgo: number,
  change: Partial<Reading> = {},
): Reading => ({
  receivedAt: ago(minutesAgo),
  batteryPercent: 80,
  rssi: -60,
  storageUsedPercent: 10,
  uploadRetries24h: 0,
  ...change,
});
const codes = (change: Partial<Reading>) =>
  deriveHealth([reading(1, change)], now).alerts.map((a) => a.code);

describe('deriveHealth', () => {
  it('is unknown with no heartbeat', () => {
    expect(deriveHealth([], now)).toStrictEqual({
      status: 'unknown',
      alerts: [],
    });
  });

  it('goes offline after exactly 30 minutes of silence', () => {
    expect(deriveHealth([reading(29.9)], now).status).toBe('online');
    expect(deriveHealth([reading(30)], now)).toStrictEqual({
      status: 'offline',
      alerts: [{ code: 'NO_HEARTBEAT', since: ago(30) }],
    });
  });

  it('shows only NO_HEARTBEAT for an offline sensor with bad readings', () => {
    const { alerts } = deriveHealth(
      [reading(45, { batteryPercent: 3, rssi: -95 })],
      now,
    );
    expect(alerts).toStrictEqual([{ code: 'NO_HEARTBEAT', since: ago(45) }]);
  });

  it.each([
    [{ batteryPercent: 19.9 }, 'attention', ['LOW_BATTERY']],
    [{ batteryPercent: 20 }, 'online', []],
    [{ rssi: -86 }, 'attention', ['WEAK_SIGNAL']],
    [{ rssi: -85 }, 'online', []],
    [{ rssi: null }, 'online', []],
    [{ storageUsedPercent: 90 }, 'online', ['LOW_STORAGE']],
    [{ storageUsedPercent: 89.9 }, 'online', []],
    [{ uploadRetries24h: 4 }, 'online', ['UPLOAD_RETRIES']],
    [{ uploadRetries24h: 3 }, 'online', []],
  ])('reads %o as %s', (change, status, expected) => {
    expect(deriveHealth([reading(1, change)], now).status).toBe(status);
    expect(codes(change)).toStrictEqual(expected);
  });

  it('dates an alert from the start of the current bad run', () => {
    const low = { batteryPercent: 10 };
    const history = [
      reading(300, low),
      reading(200),
      reading(100, low),
      reading(1, low),
    ];
    expect(deriveHealth(history, now).alerts).toStrictEqual([
      { code: 'LOW_BATTERY', since: ago(100) },
    ]);
  });

  it('looks back 24 hours at most', () => {
    const low = { batteryPercent: 10 };
    const history = [
      reading(25 * 60, low),
      reading(23 * 60, low),
      reading(1, low),
    ];
    expect(deriveHealth(history, now).alerts[0]!.since).toStrictEqual(
      ago(23 * 60),
    );
  });
});

describe('batterySeries', () => {
  it('has 25 points, all null without heartbeats', () => {
    expect(batterySeries([], now)).toStrictEqual(
      Array.from({ length: 25 }, () => null),
    );
  });

  it('keeps the last reading of each hour, oldest first', () => {
    const series = batterySeries(
      [
        reading(25 * 60, { batteryPercent: 99 }),
        reading(24 * 60, { batteryPercent: 90 }),
        reading(50, { batteryPercent: 60 }),
        reading(5, { batteryPercent: 50 }),
      ],
      now,
    );
    expect(series).toHaveLength(25);
    expect(series[0]).toBe(90);
    expect(series[24]).toBe(50);
    expect(series.filter((p) => p !== null)).toStrictEqual([90, 50]);
  });

  it('puts a reading stamped just after `now` in the newest point', () => {
    expect(batterySeries([reading(-0.01)], now)[24]).toBe(80);
  });
});
