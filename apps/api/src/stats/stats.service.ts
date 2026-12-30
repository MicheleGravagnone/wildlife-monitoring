import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  hourBuckets,
  lastDates,
  toParkStats,
  toSpeciesStats,
  type ParkSpeciesRow,
  type SpeciesHourRow,
} from './stats-shapes.js';
import type {
  DailyQueryDto,
  HourlyQueryDto,
  ParkStatsQueryDto,
  SpeciesStatsQueryDto,
  SummaryQueryDto,
} from './stats-query.dto.js';

type Filters = {
  from?: Date;
  to?: Date;
  species?: string[];
  parkName?: string;
};

/**
 * The `FROM … WHERE` every query shares. Statistics are public, so only
 * IDENTIFIED detections are ever counted. Timestamps go in as ISO strings: the
 * adapter would send a `Date` without its offset
 */
function sightings({ from, to, species, parkName }: Filters): Prisma.Sql {
  const conditions = [Prisma.sql`d."classificationStatus" = 'identified'`];
  if (from) {
    conditions.push(
      Prisma.sql`d."capturedAt" >= ${from.toISOString()}::timestamptz`,
    );
  }
  if (to) {
    conditions.push(
      Prisma.sql`d."capturedAt" < ${to.toISOString()}::timestamptz`,
    );
  }
  if (species) {
    conditions.push(Prisma.sql`d."speciesLabel" IN (${Prisma.join(species)})`);
  }
  if (parkName) conditions.push(Prisma.sql`p."parkName" = ${parkName}`);
  return Prisma.sql`
    FROM "Detection" d
    JOIN "Deployment" p ON p.id = d."deploymentId"
    WHERE ${Prisma.join(conditions, ' AND ')}`;
}

/** Hour of day of `capturedAt` on the wall clock of `tz` */
const localHour = (tz: string) =>
  Prisma.sql`EXTRACT(HOUR FROM d."capturedAt" AT TIME ZONE ${tz})::int`;

@Injectable()
export class StatsService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(dto: SummaryQueryDto) {
    const [[totals], deployments] = await Promise.all([
      this.prisma.$queryRaw<
        {
          sightings: number;
          species: number;
          lastSightingAt: Date | null;
        }[]
      >`
        SELECT COUNT(*)::int AS sightings,
               COUNT(DISTINCT d."speciesLabel")::int AS species,
               MAX(d."capturedAt") AS "lastSightingAt"
        ${sightings(dto)}`,
      // Parks and installations describe the network, so the range is ignored
      this.prisma.deployment.findMany({
        select: { parkName: true, sensorId: true },
      }),
    ]);
    return {
      sightings: totals!.sightings,
      species: totals!.species,
      parks: new Set(deployments.map((d) => d.parkName)).size,
      // Each sensor has exactly one latest installation
      activeDeployments: new Set(deployments.map((d) => d.sensorId)).size,
      lastSightingAt: totals!.lastSightingAt,
    };
  }

  async species(dto: SpeciesStatsQueryDto) {
    const rows = await this.prisma.$queryRaw<SpeciesHourRow[]>`
      SELECT d."speciesLabel",
             p."parkName",
             ${localHour(dto.tz)} AS hour,
             COUNT(*)::int AS sightings,
             MIN(d."capturedAt") AS "firstSeenAt",
             MAX(d."capturedAt") AS "lastSeenAt"
      ${sightings(dto)}
      GROUP BY 1, 2, 3`;
    return { items: toSpeciesStats(rows) };
  }

  async parks(dto: ParkStatsQueryDto) {
    const [parks, rows] = await Promise.all([
      this.prisma.deployment.findMany({
        distinct: ['parkName'],
        select: { parkName: true },
      }),
      this.prisma.$queryRaw<ParkSpeciesRow[]>`
        SELECT p."parkName",
               d."speciesLabel",
               COUNT(*)::int AS sightings,
               MAX(d."capturedAt") AS "lastSeenAt"
        ${sightings(dto)}
        GROUP BY 1, 2`,
    ]);
    return {
      items: toParkStats(
        parks.map((park) => park.parkName),
        rows,
      ),
    };
  }

  async hourlyActivity(dto: HourlyQueryDto) {
    const rows = await this.prisma.$queryRaw<
      { hour: number; sightings: number }[]
    >`
      SELECT ${localHour(dto.tz)} AS hour, COUNT(*)::int AS sightings
      ${sightings(dto)}
      GROUP BY 1`;
    return {
      tz: dto.tz,
      buckets: hourBuckets(rows).map((count, hour) => ({
        hour,
        sightings: count,
      })),
    };
  }

  async daily({ days, species, parkName, tz }: DailyQueryDto) {
    const dates = lastDates(new Date(), days, tz);
    // The bounds are local midnights, turned into instants by Postgres. They
    // stay on the bare column, so an index on `capturedAt` can still be used
    const rows = await this.prisma.$queryRaw<
      { date: string; sightings: number }[]
    >`
      SELECT to_char(d."capturedAt" AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS date,
             COUNT(*)::int AS sightings
      ${sightings({ species, parkName })}
        AND d."capturedAt" >= (${dates[0]}::date)::timestamp AT TIME ZONE ${tz}
        AND d."capturedAt" < (${dates.at(-1)}::date + 1)::timestamp AT TIME ZONE ${tz}
      GROUP BY 1`;
    const counts = new Map(rows.map((row) => [row.date, row.sightings]));
    return {
      tz,
      buckets: dates.map((date) => ({
        date,
        sightings: counts.get(date) ?? 0,
      })),
    };
  }
}
