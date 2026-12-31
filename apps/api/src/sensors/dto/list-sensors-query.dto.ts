import { z } from 'zod';
import { pageQueryShape } from '../../pagination.js';

export const listSensorsQuerySchema = z.strictObject(pageQueryShape);

export type ListSensorsQueryDto = z.infer<typeof listSensorsQuerySchema>;
