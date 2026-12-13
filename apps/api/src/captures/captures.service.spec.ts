import {
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma, type Capture } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RabbitmqService } from '../rabbitmq/rabbitmq.service.js';
import { StorageService } from '../storage/storage.service.js';
import { deployment, recordId } from '../../test/support/fixtures.js';
import { buildImageKey, CapturesService, isJpeg } from './captures.service.js';

const dto = {
  eventId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  deploymentId: recordId,
  capturedAt: '2026-11-02T08:00:00.000Z',
};
const imageKey = `captures/${recordId}/2026/11/02/${dto.eventId}.jpg`;
const capture: Capture = {
  id: recordId,
  ...dto,
  capturedAt: new Date(dto.capturedAt),
  imageKey,
  publishedAt: null,
  createdAt: new Date(dto.capturedAt),
};
const image = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
const accepted = { eventId: dto.eventId, status: 'QUEUED' };

describe('buildImageKey', () => {
  it('uses the UTC date, not the local one', () => {
    expect(buildImageKey('dep', '2026-12-31T23:30:00.000Z', 'event')).toBe(
      'captures/dep/2026/12/31/event.jpg',
    );
  });
});

describe('isJpeg', () => {
  it('accepts only the JPEG signature', () => {
    expect(isJpeg(image)).toBe(true);
    expect(isJpeg(Buffer.from([0xff, 0xd8]))).toBe(false);
    expect(isJpeg(Buffer.from('\x89PNG'))).toBe(false);
  });
});

describe('CapturesService', () => {
  const prisma = {
    capture: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    deployment: { findUnique: vi.fn() },
  };
  const storage = { uploadImage: vi.fn() };
  const rabbitmq = { publishCapture: vi.fn() };
  let service: CapturesService;

  beforeEach(() => {
    vi.resetAllMocks();
    prisma.deployment.findUnique.mockResolvedValue(deployment);
    prisma.capture.create.mockResolvedValue(capture);
    service = new CapturesService(
      prisma as unknown as PrismaService,
      storage as unknown as StorageService,
      rabbitmq as unknown as RabbitmqService,
    );
  });

  it('uploads, records, publishes and then marks as published', async () => {
    await expect(service.ingest(dto, image)).resolves.toEqual(accepted);

    expect(storage.uploadImage).toHaveBeenCalledWith(
      imageKey,
      image,
      'image/jpeg',
    );
    expect(rabbitmq.publishCapture).toHaveBeenCalledWith({ ...dto, imageKey });
    expect(prisma.capture.update).toHaveBeenCalledWith({
      where: { id: capture.id },
      data: { publishedAt: expect.any(Date) },
    });
    const order = [
      storage.uploadImage,
      prisma.capture.create,
      rabbitmq.publishCapture,
      prisma.capture.update,
    ].map((mock) => mock.mock.invocationCallOrder[0]);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('does not queue a published capture again', async () => {
    prisma.capture.findUnique.mockResolvedValue({
      ...capture,
      publishedAt: new Date(),
    });

    await expect(service.ingest(dto, image)).resolves.toEqual(accepted);
    expect(storage.uploadImage).not.toHaveBeenCalled();
    expect(rabbitmq.publishCapture).not.toHaveBeenCalled();
  });

  it('publishes a stored capture that was never published', async () => {
    prisma.capture.findUnique.mockResolvedValue(capture);

    await expect(service.ingest(dto, image)).resolves.toEqual(accepted);
    expect(storage.uploadImage).not.toHaveBeenCalled();
    expect(rabbitmq.publishCapture).toHaveBeenCalledOnce();
  });

  it('rejects a reused event ID with different metadata', async () => {
    prisma.capture.findUnique.mockResolvedValue(capture);

    await expect(
      service.ingest({ ...dto, capturedAt: '2026-11-02T09:00:00.000Z' }, image),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it.each([
    ['an unknown deployment', null],
    [
      'a capture before installation',
      { ...deployment, installedAt: new Date('2026-12-01T00:00:00.000Z') },
    ],
  ])('rejects %s without uploading', async (_name, found) => {
    prisma.deployment.findUnique.mockResolvedValue(found);

    await expect(service.ingest(dto, image)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    expect(storage.uploadImage).not.toHaveBeenCalled();
  });

  it('adopts the row of a concurrent request that inserted first', async () => {
    prisma.capture.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...capture, publishedAt: new Date() });
    prisma.capture.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint violation', {
        code: 'P2002',
        clientVersion: '7.10.1',
      }),
    );

    await expect(service.ingest(dto, image)).resolves.toEqual(accepted);
    expect(rabbitmq.publishCapture).not.toHaveBeenCalled();
  });

  it('leaves the capture unpublished when publishing fails', async () => {
    rabbitmq.publishCapture.mockRejectedValue(new Error('timeout'));

    await expect(service.ingest(dto, image)).rejects.toThrow('timeout');
    expect(prisma.capture.update).not.toHaveBeenCalled();
  });
});
