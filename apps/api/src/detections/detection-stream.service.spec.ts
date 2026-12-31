import { EventEmitter } from 'node:events';
import type { Response } from 'express';
import { AuthService } from '../auth/auth.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  DetectionStreamService,
  PING_INTERVAL_MS,
} from './detection-stream.service.js';
import { detection, recordId } from '../../test/support/fixtures.js';

const record = (id: string) => ({
  ...detection,
  id,
  deployment: {
    name: 'North trail',
    parkName: 'Test park',
    latitude: 51.7592,
    longitude: 19.456,
    sensorId: recordId,
    sensor: { deviceId: 'esp32-test-001' },
  },
});

function fakeResponse() {
  const res = Object.assign(new EventEmitter(), {
    sent: [] as string[],
    ended: false,
    status: vi.fn(),
    vary: vi.fn(),
    setHeader: vi.fn(),
    flushHeaders: vi.fn(),
    write: (chunk: string) => res.sent.push(chunk),
    end: () => {
      res.ended = true;
      res.emit('close');
    },
  });
  return res;
}

const ids = (res: ReturnType<typeof fakeResponse>) =>
  res.sent.flatMap((chunk) => /^id: (.+)$/m.exec(chunk)?.[1] ?? []);

describe('DetectionStreamService', () => {
  const prisma = { detection: { findUnique: vi.fn(), findMany: vi.fn() } };
  const auth = { findUser: vi.fn() };
  let service: DetectionStreamService;
  let res: ReturnType<typeof fakeResponse>;
  const open = (lastEventId?: string) =>
    service.open(res as unknown as Response, 'token', lastEventId);

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    service = new DetectionStreamService(
      prisma as unknown as PrismaService,
      auth as unknown as AuthService,
    );
    res = fakeResponse();
  });

  afterEach(() => {
    service.onModuleDestroy();
    vi.useRealTimers();
  });

  it('sends a published detection as a named event', async () => {
    await open();
    prisma.detection.findUnique.mockResolvedValue(record('a'));
    await service.publish('a');

    expect(res.sent.at(-1)).toMatch(/^id: a\nevent: detection\ndata: \{/);
    expect(res.sent.at(-1)).not.toContain('imageKey');
    expect(prisma.detection.findMany).not.toHaveBeenCalled();
  });

  it('replays missed detections first and sends none twice', async () => {
    let finishReplay!: (rows: unknown[]) => void;
    prisma.detection.findUnique
      .mockResolvedValueOnce({ createdAt: detection.createdAt })
      .mockResolvedValueOnce(record('b'))
      .mockResolvedValueOnce(record('c'));
    prisma.detection.findMany.mockReturnValue(
      new Promise((resolve) => (finishReplay = resolve)),
    );

    const opening = open(recordId);
    // Both arrive while the replay is still running
    await service.publish('b');
    await service.publish('c');
    finishReplay([record('a'), record('b')]);
    await opening;

    expect(ids(res)).toStrictEqual(['a', 'b', 'c']);
  });

  it('pings while the session is valid and then closes', async () => {
    await open();
    auth.findUser.mockResolvedValueOnce({ id: recordId });
    await vi.advanceTimersByTimeAsync(PING_INTERVAL_MS);
    expect(res.sent.at(-1)).toBe(': ping\n\n');

    auth.findUser.mockResolvedValueOnce(null);
    await vi.advanceTimersByTimeAsync(PING_INTERVAL_MS);
    expect(res.ended).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not fail the caller when the lookup fails', async () => {
    await open();
    prisma.detection.findUnique.mockRejectedValue(new Error('db'));
    await expect(service.publish('a')).resolves.toBeUndefined();
  });

  it('reads nothing when nobody is listening', async () => {
    await service.publish('a');
    expect(prisma.detection.findUnique).not.toHaveBeenCalled();
  });
});
