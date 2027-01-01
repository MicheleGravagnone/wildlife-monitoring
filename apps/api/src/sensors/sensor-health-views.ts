import type {
  Deployment,
  Heartbeat,
  Sensor,
} from '../generated/prisma/client.js';
import { PowerSource } from '../generated/prisma/client.js';
import {
  deriveHealth,
  SENSOR_STATUSES,
  type SensorAlert,
  type SensorStatus,
} from './sensor-health.js';

export interface HeartbeatView {
  receivedAt: Date;
  batteryPercent: number;
  batteryVoltage: number;
  rssi: number | null;
  firmwareVersion: string;
  temperatureC: number | null;
  storageUsedPercent: number | null;
  uptimeSeconds: number;
  powerSource: 'battery' | 'solar';
  uploadRetries24h: number;
}

export interface SensorHealthView {
  sensor: Sensor;
  deployment: Deployment | null;
  status: SensorStatus;
  alerts: SensorAlert[];
  lastHeartbeat: HeartbeatView | null;
  capturesToday: number;
}

export interface SensorHealthDetailView extends SensorHealthView {
  batterySeries: (number | null)[];
}

// Every public field is listed, so a new column is never exposed by accident
function toHeartbeatView(h: Heartbeat): HeartbeatView {
  return {
    receivedAt: h.receivedAt,
    batteryPercent: h.batteryPercent,
    batteryVoltage: h.batteryVoltage,
    rssi: h.rssi,
    firmwareVersion: h.firmwareVersion,
    temperatureC: h.temperatureC,
    storageUsedPercent: h.storageUsedPercent,
    uptimeSeconds: h.uptimeSeconds,
    powerSource: h.powerSource === PowerSource.SOLAR ? 'solar' : 'battery',
    uploadRetries24h: h.uploadRetries24h,
  };
}

export function toSensorHealth(
  sensor: Sensor,
  deployment: Deployment | null,
  history: readonly Heartbeat[],
  capturesToday: number,
  now: Date,
): SensorHealthView {
  const latest = history.at(-1);
  return {
    sensor,
    deployment,
    ...deriveHealth(history, now),
    lastHeartbeat: latest ? toHeartbeatView(latest) : null,
    capturesToday,
  };
}

/** Unhealthy first, then by park. Sensors without a deployment come last */
export function byUrgency(a: SensorHealthView, b: SensorHealthView): number {
  return (
    SENSOR_STATUSES.indexOf(a.status) - SENSOR_STATUSES.indexOf(b.status) ||
    Number(!a.deployment) - Number(!b.deployment) ||
    (a.deployment?.parkName ?? '').localeCompare(
      b.deployment?.parkName ?? '',
      'pl',
    ) ||
    a.sensor.name.localeCompare(b.sensor.name, 'pl') ||
    a.sensor.id.localeCompare(b.sensor.id)
  );
}
