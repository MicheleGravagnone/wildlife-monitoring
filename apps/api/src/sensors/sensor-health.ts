import type { Heartbeat } from '../generated/prisma/client.js';

const HOUR_MS = 60 * 60 * 1000;
const OFFLINE_AFTER_MS = 30 * 60 * 1000;
const ALERT_LOOKBACK_MS = 24 * HOUR_MS;
const SERIES_POINTS = 25;
/** How far back the caller has to load heartbeats to fill the battery series */
export const HISTORY_MS = SERIES_POINTS * HOUR_MS;

/** Most urgent first: the order the health list is sorted in */
export const SENSOR_STATUSES = [
  'offline',
  'attention',
  'unknown',
  'online',
] as const;
export type SensorStatus = (typeof SENSOR_STATUSES)[number];

export type Reading = Pick<
  Heartbeat,
  | 'receivedAt'
  | 'batteryPercent'
  | 'rssi'
  | 'storageUsedPercent'
  | 'uploadRetries24h'
>;

const isLowBattery = (r: Reading) => r.batteryPercent < 20;
const isWeakSignal = (r: Reading) => r.rssi != null && r.rssi < -85;

const ALERT_RULES = [
  { code: 'LOW_BATTERY', applies: isLowBattery },
  { code: 'WEAK_SIGNAL', applies: isWeakSignal },
  {
    code: 'LOW_STORAGE',
    applies: (r: Reading) =>
      r.storageUsedPercent != null && r.storageUsedPercent >= 90,
  },
  {
    code: 'UPLOAD_RETRIES',
    applies: (r: Reading) => r.uploadRetries24h > 3,
  },
] as const;

export interface SensorAlert {
  code: 'NO_HEARTBEAT' | (typeof ALERT_RULES)[number]['code'];
  since: Date;
}

/**
 * `history` is one sensor's readings, oldest first, ending with its latest one.
 * A sensor that has been silent for longer than the history still needs that
 * latest reading, or it would count as never seen.
 */
export function deriveHealth(
  history: readonly Reading[],
  now: Date,
): { status: SensorStatus; alerts: SensorAlert[] } {
  const latest = history.at(-1);
  if (!latest) return { status: 'unknown', alerts: [] };

  if (now.getTime() - latest.receivedAt.getTime() >= OFFLINE_AFTER_MS) {
    // Its other readings are stale, so they raise no alerts. The silence
    // dates from when the sensor was last heard
    return {
      status: 'offline',
      alerts: [{ code: 'NO_HEARTBEAT', since: latest.receivedAt }],
    };
  }

  const recent = history.filter(
    (r) => now.getTime() - r.receivedAt.getTime() <= ALERT_LOOKBACK_MS,
  );
  const alerts = ALERT_RULES.filter((rule) => rule.applies(latest)).map(
    ({ code, applies }) => {
      // The run starts just after the last reading that was fine
      const lastFine = recent.findLastIndex((r) => !applies(r));
      return { code, since: recent[lastFine + 1]!.receivedAt };
    },
  );
  const needsAttention = isLowBattery(latest) || isWeakSignal(latest);
  return { status: needsAttention ? 'attention' : 'online', alerts };
}

/** The last battery reading in each of the past 25 hours, oldest first */
export function batterySeries(
  history: readonly Reading[],
  now: Date,
): (number | null)[] {
  const series = Array.from<unknown, number | null>(
    { length: SERIES_POINTS },
    () => null,
  );
  for (const r of history) {
    const age = now.getTime() - r.receivedAt.getTime();
    // The database stamps receivedAt, so it can be slightly ahead of `now`
    const hoursAgo = Math.max(0, Math.floor(age / HOUR_MS));
    // Oldest first, so a later reading in the same hour replaces an earlier one
    if (hoursAgo < SERIES_POINTS) {
      series[SERIES_POINTS - 1 - hoursAgo] = r.batteryPercent;
    }
  }
  return series;
}
