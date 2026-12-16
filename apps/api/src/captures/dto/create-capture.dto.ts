import { z } from 'zod';

// Lowercased because Postgres returns UUIDs in lowercase, so a retry in uppercase still matches
const uuid = z.uuid().toLowerCase();

export const createCaptureSchema = z.strictObject({
  eventId: uuid,
  deploymentId: uuid,
  capturedAt: z.iso.datetime(),
});

export type CreateCaptureDto = z.infer<typeof createCaptureSchema>;
