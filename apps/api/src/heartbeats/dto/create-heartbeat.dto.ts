import { z } from 'zod';

// The largest value a Postgres integer column holds
const MAX_INT = 2_147_483_647;
const count = z.int().min(0).max(MAX_INT);

export const createHeartbeatSchema = z.strictObject({
  deviceId: z.string().min(1),
  sentAt: z.iso.datetime(),
  batteryPercent: z.number().min(0).max(100),
  batteryVoltage: z.number().min(0),
  rssi: z.int().min(-MAX_INT).max(MAX_INT).nullable().optional(),
  firmwareVersion: z.string().min(1),
  temperatureC: z.number().nullable().optional(),
  storageUsedPercent: z.number().min(0).max(100).nullable().optional(),
  uptimeSeconds: count,
  powerSource: z.enum(['battery', 'solar']),
  uploadRetries24h: count.default(0),
});

export type CreateHeartbeatDto = z.infer<typeof createHeartbeatSchema>;
