import { z } from 'zod';
import { pageQueryShape } from '../../pagination.js';

export const listDeploymentsQuerySchema = z.strictObject({
  ...pageQueryShape,
  sensorId: z.uuid().optional(),
});

export type ListDeploymentsQueryDto = z.infer<
  typeof listDeploymentsQuerySchema
>;
