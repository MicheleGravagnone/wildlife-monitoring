import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client.js';
import { timeOfDayRanges } from './time-of-day.js';
import type { ListDetectionsQueryDto } from './dto/list-detections-query.dto.js';

const isUuid = (value: string) => z.uuid().safeParse(value).success;

/**
 * The one filter behind both the page query and the count, so `total` can
 * never disagree with `items`. Staff-only parameters are dropped for visitors
 */
export function buildDetectionWhere(
  dto: ListDetectionsQueryDto,
  staff: boolean,
  /** The span to search; needed by `timeOfDay`, which turns into one range per day */
  bounds?: { from: Date; to: Date },
): Prisma.DetectionWhereInput {
  const conditions: Prisma.DetectionWhereInput[] = [];

  // Visitors only ever see IDENTIFIED rows, whatever they ask for
  if (!staff) {
    conditions.push({ classificationStatus: 'IDENTIFIED' });
  } else if (dto.classificationStatus) {
    conditions.push({ classificationStatus: { in: dto.classificationStatus } });
  }

  if (dto.from || dto.to) {
    // `from` is inclusive and `to` is exclusive
    conditions.push({ capturedAt: { gte: dto.from, lt: dto.to } });
  }
  if (dto.species) {
    conditions.push({ speciesLabel: { in: dto.species } });
  }
  if (dto.timeOfDay) {
    if (!bounds) throw new Error('timeOfDay needs the span to search');
    const ranges = timeOfDayRanges(dto.timeOfDay, bounds.from, bounds.to);
    // An empty `OR` matches nothing, which is right when no range exists
    conditions.push({ OR: ranges.map((capturedAt) => ({ capturedAt })) });
  }
  if (dto.parkName) {
    conditions.push({ deployment: { parkName: dto.parkName } });
  }

  if (staff) {
    if (dto.deploymentId) conditions.push({ deploymentId: dto.deploymentId });
    if (dto.sensorId)
      conditions.push({ deployment: { sensorId: dto.sensorId } });
    // A null confidence never satisfies `gte`, which is what the contract asks
    if (dto.minConfidence !== undefined) {
      conditions.push({ confidence: { gte: dto.minConfidence } });
    }
  }

  if (dto.q) {
    const matches: Prisma.DetectionWhereInput[] = [
      { speciesLabel: { contains: dto.q, mode: 'insensitive' } },
    ];
    if (staff) {
      matches.push({
        deployment: {
          sensor: { deviceId: { contains: dto.q, mode: 'insensitive' } },
        },
      });
      // Uuid columns have no substring operators, so only a whole uuid matches
      if (isUuid(dto.q)) matches.push({ id: dto.q }, { eventId: dto.q });
    }
    conditions.push({ OR: matches });
  }

  return { AND: conditions };
}

const newest = [
  { capturedAt: 'desc' },
  { id: 'desc' },
] satisfies Prisma.DetectionOrderByWithRelationInput[];

/**
 * Every order ends in `capturedAt` and `id`, so rows with equal sort keys
 * keep a stable position and a row cannot appear on two pages
 */
export function buildDetectionOrderBy(
  sort: ListDetectionsQueryDto['sort'],
  staff: boolean,
): Prisma.DetectionOrderByWithRelationInput[] {
  switch (sort) {
    case 'oldest':
      return [{ capturedAt: 'asc' }, { id: 'asc' }];
    case 'species':
      return [{ speciesLabel: { sort: 'asc', nulls: 'last' } }, ...newest];
    case 'confidence':
      // Visitors cannot see confidence, so sorting by it would leak its order
      if (!staff) return newest;
      // Postgres puts nulls first when descending, so ask for them last
      return [{ confidence: { sort: 'desc', nulls: 'last' } }, ...newest];
    case 'newest':
      return newest;
  }
}
