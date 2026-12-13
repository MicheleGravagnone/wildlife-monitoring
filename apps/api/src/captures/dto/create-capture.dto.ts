import { z } from 'zod';

// Lowercased because Postgres returns UUIDs in lowercase: a retry sent in
// uppercase must still compare equal to the stored row.
const uuid = z.uuid().toLowerCase();

export const createCaptureSchema = z.strictObject({
  eventId: uuid,
  deploymentId: uuid,
  capturedAt: z.iso.datetime(),
});

export type CreateCaptureDto = z.infer<typeof createCaptureSchema>;
