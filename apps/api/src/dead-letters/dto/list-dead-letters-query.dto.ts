import { z } from 'zod';

export const listDeadLettersQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(24),
});

export type ListDeadLettersQueryDto = z.infer<
  typeof listDeadLettersQuerySchema
>;
