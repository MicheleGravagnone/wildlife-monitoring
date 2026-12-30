import { z } from 'zod';
import { repeatable } from '../detections/dto/list-detections-query.dto.js';

const instant = z.iso
  .datetime()
  .transform((value) => new Date(value))
  .optional();
const parkName = z.string().trim().min(1).optional();
const species = repeatable(z.string().trim().min(1));

/**
 * Postgres reads a bare offset such as `+01:00` with the opposite sign, so only
 * zone names are allowed
 */
function isTimeZoneName(value: string): boolean {
  if (!/^[A-Za-z]/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const tz = z
  .string()
  .refine(isTimeZoneName, { message: 'Unknown time zone' })
  .default('Europe/Warsaw');

// `from` is inclusive and `to` is exclusive, as in the detection list
const ranged = <T extends z.ZodRawShape>(shape: T) =>
  z.strictObject({ from: instant, to: instant, ...shape }).refine(
    (dto) => {
      const { from, to } = dto as { from?: Date; to?: Date };
      return !from || !to || from < to;
    },
    { message: '`from` must be earlier than `to`', path: ['from'] },
  );

export const summaryQuerySchema = ranged({});
export const speciesStatsQuerySchema = ranged({ parkName, tz });
export const parkStatsQuerySchema = ranged({ species });
export const hourlyQuerySchema = ranged({ species, parkName, tz });
export const dailyQuerySchema = z.strictObject({
  days: z.coerce.number().int().min(1).max(90).default(30),
  species,
  parkName,
  tz,
});

export type SummaryQueryDto = z.infer<typeof summaryQuerySchema>;
export type SpeciesStatsQueryDto = z.infer<typeof speciesStatsQuerySchema>;
export type ParkStatsQueryDto = z.infer<typeof parkStatsQuerySchema>;
export type HourlyQueryDto = z.infer<typeof hourlyQuerySchema>;
export type DailyQueryDto = z.infer<typeof dailyQuerySchema>;
