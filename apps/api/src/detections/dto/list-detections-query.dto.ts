import { z } from 'zod';
import { timeOfDayValues } from '../time-of-day.js';

/**
 * `?species=fox` arrives as a string and `?species=fox&species=deer` as an
 * array, so a single value is wrapped before the array is validated
 */
export const repeatable = <T extends z.ZodType>(item: T) =>
  z.preprocess(
    (value) => (value === undefined || Array.isArray(value) ? value : [value]),
    z.array(item).min(1).max(20).optional(),
  );

export const listDetectionQuerySchema = z
  .strictObject({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(500).default(24),
    // `from` is inclusive and `to` is exclusive, so adjacent windows never overlap
    from: z.iso
      .datetime()
      .transform((value) => new Date(value))
      .optional(),
    to: z.iso
      .datetime()
      .transform((value) => new Date(value))
      .optional(),
    q: z.string().trim().min(1).max(100).optional(),
    species: repeatable(z.string().trim().min(1)),
    parkName: z.string().trim().min(1).optional(),
    timeOfDay: repeatable(z.enum(timeOfDayValues)),
    // Staff only. The service ignores them for visitors
    deploymentId: z.uuid().optional(),
    sensorId: z.uuid().optional(),
    classificationStatus: repeatable(
      z.enum(['IDENTIFIED', 'UNKNOWN', 'NO_ANIMAL']),
    ),
    minConfidence: z.coerce.number().min(0).max(1).optional(),
    sort: z
      .enum(['newest', 'oldest', 'species', 'confidence'])
      .default('newest'),
  })
  .refine((dto) => !dto.from || !dto.to || dto.from < dto.to, {
    message: '`from` must be earlier than `to`',
    path: ['from'],
  });

export type ListDetectionsQueryDto = z.infer<typeof listDetectionQuerySchema>;
