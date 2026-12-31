import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type { Response } from 'express';
import { AuthService } from '../auth/auth.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  authenticatedDetectionSelect,
  toAuthenticatedDetection,
  type AuthenticatedDetectionRecord,
} from './detection-views.js';

export const PING_INTERVAL_MS = 25_000;
/** The most missed events sent after a reconnect */
export const REPLAY_LIMIT = 500;

type Client = {
  res: Response;
  /** Events that arrive during the replay, held back to keep the order */
  held: AuthenticatedDetectionRecord[] | null;
};

const frame = (record: AuthenticatedDetectionRecord) =>
  `id: ${record.id}\nevent: detection\ndata: ${JSON.stringify(toAuthenticatedDetection(record))}\n\n`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Server-Sent Events for new detections. Subscribers are held in memory, so
 * this covers detections stored by this process: the API runs as one instance
 */
@Injectable()
export class DetectionStreamService implements OnModuleDestroy {
  private readonly logger = new Logger(DetectionStreamService.name);
  private readonly clients = new Set<Client>();
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  async open(
    res: Response,
    sessionToken: string,
    lastEventId?: string,
  ): Promise<void> {
    res.status(200);
    res.vary('Cookie');
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store');
    res.flushHeaders();

    const client: Client = { res, held: [] };
    // Subscribed before the replay, so nothing stored meanwhile is missed
    this.clients.add(client);
    const ping = setInterval(() => {
      void this.ping(client, sessionToken);
    }, PING_INTERVAL_MS);
    res.on('close', () => {
      clearInterval(ping);
      this.clients.delete(client);
    });
    res.write(': connected\n\n');

    try {
      const missed = await this.after(lastEventId);
      for (const record of missed) res.write(frame(record));
      const replayed = new Set(missed.map((record) => record.id));
      for (const record of client.held ?? []) {
        if (!replayed.has(record.id)) res.write(frame(record));
      }
      client.held = null;
    } catch (err) {
      // The browser reconnects with the same Last-Event-ID and tries again
      this.logger.error(`Replay failed: ${String(err)}`);
      res.end();
    }
  }

  /**
   * Sends a newly stored detection to every client. It never rejects, so a
   * broken stream can't fail the request or message that stored the record
   */
  publish(id: string): Promise<void> {
    // One at a time: the last id a client saw must be the newest it was sent
    this.queue = this.queue.then(() => this.send(id));
    return this.queue;
  }

  /** Open streams would otherwise keep the server from closing */
  onModuleDestroy(): void {
    for (const { res } of this.clients) res.end();
    this.clients.clear();
  }

  private async send(id: string): Promise<void> {
    if (this.clients.size === 0) return;
    try {
      const record = await this.prisma.detection.findUnique({
        where: { id },
        select: authenticatedDetectionSelect,
      });
      if (!record) return;
      for (const client of this.clients) {
        if (client.held) client.held.push(record);
        else client.res.write(frame(record));
      }
    } catch (err) {
      this.logger.error(`Could not stream detection ${id}: ${String(err)}`);
    }
  }

  /** Detections stored after the given one. None if the id is unknown */
  private async after(id?: string): Promise<AuthenticatedDetectionRecord[]> {
    if (!id || !UUID.test(id)) return [];
    const last = await this.prisma.detection.findUnique({
      where: { id },
      select: { createdAt: true },
    });
    if (!last) return [];
    return this.prisma.detection.findMany({
      where: {
        OR: [
          { createdAt: { gt: last.createdAt } },
          { createdAt: last.createdAt, id: { gt: id } },
        ],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: REPLAY_LIMIT,
      select: authenticatedDetectionSelect,
    });
  }

  /** A stream must not outlive its session: logout and expiry end it */
  private async ping(client: Client, sessionToken: string): Promise<void> {
    try {
      if (await this.auth.findUser(sessionToken))
        client.res.write(': ping\n\n');
      else client.res.end();
    } catch (err) {
      this.logger.error(`Session check failed: ${String(err)}`);
      client.res.end();
    }
  }
}
