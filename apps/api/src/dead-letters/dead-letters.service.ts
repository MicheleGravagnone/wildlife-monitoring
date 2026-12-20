import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { DeadLetterData } from './dead-letter-parser.js';
import type { ListDeadLettersQueryDto } from './dto/list-dead-letters-query.dto.js';

export type DeadLetterView = {
  id: string;
  queue: string;
  deadLetteredAt: Date;
  eventId: string | null;
  deviceId: string | null;
  reason: string;
  attempts: number;
};

export type DeadLetterPage = {
  items: DeadLetterView[];
  page: number;
  pageSize: number;
  total: number;
};

// The raw payload stays in the database; the list does not expose it
const viewSelect = {
  id: true,
  queue: true,
  deadLetteredAt: true,
  eventId: true,
  deploymentId: true,
  reason: true,
  attempts: true,
} satisfies Prisma.DeadLetterSelect;

const uuid = z.uuid();

@Injectable()
export class DeadLettersService {
  constructor(private readonly prisma: PrismaService) {}

  /** Idempotent: a redelivered copy of the same dead letter is a no-op */
  async store(data: DeadLetterData): Promise<{ created: boolean }> {
    try {
      await this.prisma.deadLetter.create({ data });
      return { created: true };
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        return { created: false };
      }
      throw err;
    }
  }

  async list({
    page,
    pageSize,
  }: ListDeadLettersQueryDto): Promise<DeadLetterPage> {
    const [items, total] = await Promise.all([
      this.prisma.deadLetter.findMany({
        select: viewSelect,
        orderBy: [{ deadLetteredAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.deadLetter.count(),
    ]);
    const deviceIds = await this.deviceIdsByDeployment(
      items.map((row) => row.deploymentId),
    );
    return {
      items: items.map(({ deploymentId, ...row }) => ({
        ...row,
        deviceId: (deploymentId && deviceIds.get(deploymentId)) || null,
      })),
      page,
      pageSize,
      total,
    };
  }

  // The payload is untrusted, so its deploymentId may not be a UUID or may
  // match nothing. Both cases simply produce no deviceId.
  private async deviceIdsByDeployment(
    deploymentIds: (string | null)[],
  ): Promise<Map<string, string>> {
    const ids = [
      ...new Set(
        deploymentIds.filter((id) => id && uuid.safeParse(id).success),
      ),
    ] as string[];
    if (ids.length === 0) return new Map();
    const deployments = await this.prisma.deployment.findMany({
      where: { id: { in: ids } },
      select: { id: true, sensor: { select: { deviceId: true } } },
    });
    return new Map(deployments.map((d) => [d.id, d.sensor.deviceId]));
  }
}
