import { Prisma } from '../generated/prisma/client.js';
import { timeOfDay, type TimeOfDay } from './time-of-day.js';

// Each view selects and maps its fields one by one, so a new column stays
// private until it is added here.

/** What visitors see: no coordinates and nothing about the hardware. */
export type PublicDetection = {
  id: string;
  capturedAt: Date;
  speciesLabel: string;
  parkName: string;
  timeOfDay: TimeOfDay;
};

export const publicDetectionSelect = {
  id: true,
  capturedAt: true,
  speciesLabel: true,
  deployment: { select: { parkName: true } },
} satisfies Prisma.DetectionSelect;

export type PublicDetectionRecord = Prisma.DetectionGetPayload<{
  select: typeof publicDetectionSelect;
}>;

/** The record must be IDENTIFIED, which guarantees a species label. */
export const toPublicDetection = (
  record: PublicDetectionRecord,
): PublicDetection => ({
  id: record.id,
  capturedAt: record.capturedAt,
  speciesLabel: record.speciesLabel!,
  parkName: record.deployment.parkName,
  timeOfDay: timeOfDay(record.capturedAt),
});

export const authenticatedDetectionSelect = {
  id: true,
  eventId: true,
  deploymentId: true,
  capturedAt: true,
  classificationStatus: true,
  speciesLabel: true,
  confidence: true,
  imageKey: true,
  modelVersion: true,
  classifiedAt: true,
  createdAt: true,
  deployment: {
    select: {
      name: true,
      parkName: true,
      latitude: true,
      longitude: true,
      sensorId: true,
      sensor: { select: { deviceId: true } },
    },
  },
} satisfies Prisma.DetectionSelect;

export type AuthenticatedDetectionRecord = Prisma.DetectionGetPayload<{
  select: typeof authenticatedDetectionSelect;
}>;

/** What signed-in users see. The image key stays on the server. */
export type AuthenticatedDetection = Omit<
  AuthenticatedDetectionRecord,
  'imageKey' | 'deployment'
> & {
  hasImage: boolean;
  latitude: number;
  longitude: number;
  parkName: string;
  deploymentName: string;
  sensorId: string;
  deviceId: string;
  timeOfDay: TimeOfDay;
};

export const toAuthenticatedDetection = (
  record: AuthenticatedDetectionRecord,
): AuthenticatedDetection => ({
  id: record.id,
  eventId: record.eventId,
  deploymentId: record.deploymentId,
  capturedAt: record.capturedAt,
  classificationStatus: record.classificationStatus,
  speciesLabel: record.speciesLabel,
  confidence: record.confidence,
  hasImage: record.imageKey !== null,
  modelVersion: record.modelVersion,
  classifiedAt: record.classifiedAt,
  createdAt: record.createdAt,
  latitude: record.deployment.latitude,
  longitude: record.deployment.longitude,
  parkName: record.deployment.parkName,
  deploymentName: record.deployment.name,
  sensorId: record.deployment.sensorId,
  deviceId: record.deployment.sensor.deviceId,
  timeOfDay: timeOfDay(record.capturedAt),
});
