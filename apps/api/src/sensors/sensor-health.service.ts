import { Injectable } from '@nestjs/common';
import type { Heartbeat } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  batterySeries,
  HISTORY_MS,
  type SensorStatus,
} from './sensor-health.js';
import {
  byUrgency,
  toSensorHealth,
  type SensorHealthDetailView,
  type SensorHealthView,
} from './sensor-health-views.js';
import { warsawMidnight } from './warsaw-midnight.js';

@Injectable()
export class SensorHealthService {
  constructor(private readonly prisma: PrismaService) {}

  async list(statuses?: SensorStatus[]): Promise<SensorHealthView[]> {
    const items = await this.load(new Date());
    return items
      .map((item) => item.health)
      .filter((health) => !statuses || statuses.includes(health.status))
      .sort(byUrgency);
  }

  /** `null` when there is no sensor with this ID */
  async getOne(id: string): Promise<SensorHealthDetailView | null> {
    const now = new Date();
    const [item] = await this.load(now, id);
    if (!item) return null;
    return {
      ...item.health,
      batterySeries: batterySeries(item.history, now),
    };
  }

  /**
   * Every sensor, or only the one given. The number of queries does not grow
   * with the number of sensors
   */
  private async load(now: Date, sensorId?: string) {
    const [sensors, histories, captures] = await Promise.all([
      this.prisma.sensor.findMany({
        where: { id: sensorId },
        include: {
          deployments: {
            orderBy: [{ installedAt: 'desc' }, { id: 'desc' }],
          },
        },
      }),
      this.histories(now, sensorId),
      this.prisma.detection.groupBy({
        by: ['deploymentId'],
        where: {
          capturedAt: { gte: warsawMidnight(now) },
          deployment: { sensorId },
        },
        _count: { _all: true },
      }),
    ]);
    const counts = new Map(
      captures.map((row) => [row.deploymentId, row._count._all]),
    );

    return sensors.map(({ deployments, ...sensor }) => {
      const history = histories.get(sensor.id) ?? [];
      const health = toSensorHealth(
        sensor,
        deployments[0] ?? null,
        history,
        // A camera moved today keeps what it captured before the move
        deployments.reduce((sum, d) => sum + (counts.get(d.id) ?? 0), 0),
        now,
      );
      return { health, history };
    });
  }

  /**
   * Each sensor's recent heartbeats, oldest first. A sensor silent for longer
   * than that gets its latest one alone
   */
  private async histories(
    now: Date,
    sensorId?: string,
  ): Promise<Map<string, Heartbeat[]>> {
    const [recent, newest] = await Promise.all([
      this.prisma.heartbeat.findMany({
        where: {
          sensorId,
          receivedAt: { gte: new Date(now.getTime() - HISTORY_MS) },
        },
        orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.heartbeat.groupBy({
        by: ['sensorId'],
        where: { sensorId },
        _max: { receivedAt: true },
      }),
    ]);
    const histories = new Map<string, Heartbeat[]>();
    for (const h of recent) {
      const history = histories.get(h.sensorId);
      if (history) history.push(h);
      else histories.set(h.sensorId, [h]);
    }

    const silent = newest.filter((row) => !histories.has(row.sensorId));
    if (silent.length) {
      const last = await this.prisma.heartbeat.findMany({
        where: {
          OR: silent.map((row) => ({
            sensorId: row.sensorId,
            receivedAt: row._max.receivedAt!,
          })),
        },
      });
      for (const h of last) histories.set(h.sensorId, [h]);
    }
    return histories;
  }
}
