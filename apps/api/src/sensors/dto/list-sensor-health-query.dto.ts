import { z } from 'zod';
import { SENSOR_STATUSES } from '../sensor-health.js';

const status = z.enum(SENSOR_STATUSES);

export const listSensorHealthQuerySchema = z.strictObject({
  // `?status=offline` arrives as a string, a repeated one as an array
  status: z
    .union([status.transform((value) => [value]), z.array(status)])
    .optional(),
});

export type ListSensorHealthQueryDto = z.infer<
  typeof listSensorHealthQuerySchema
>;
