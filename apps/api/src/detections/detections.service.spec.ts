import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { DetectionsService } from './detections.service.js';
import {
  detection,
  detectionInput,
  recordId,
} from '../../test/support/fixtures.js';

describe('DetectionsService', () => {
  const delegate = {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    count: vi.fn(),
  };
  const captures = { findUnique: vi.fn() };
  const storage = { getSignedImageUrl: vi.fn() };
  let service: DetectionsService;

  beforeEach(() => {
    vi.resetAllMocks();
    service = new DetectionsService(
      {
        detection: delegate,
        capture: captures,
      } as unknown as PrismaService,
      storage as unknown as StorageService,
    );
  });

  it('returns database records', async () => {
    delegate.findMany.mockResolvedValue([detection]);
    delegate.count.mockResolvedValue(1);
    await expect(service.getAll({ page: 2, pageSize: 10 })).resolves.toEqual({
      items: [detection],
      page: 2,
      pageSize: 10,
      total: 1,
    });
    expect(delegate.findMany).toHaveBeenCalledWith({
      orderBy: [
        {
          capturedAt: 'desc',
        },
        {
          id: 'desc',
        },
      ],
      skip: 10,
      take: 10,
    });
  });

  it('looks up the requested ID and preserves a missing result', async () => {
    delegate.findUnique.mockResolvedValue(null);
    await expect(service.getOne(recordId)).resolves.toBeNull();
    expect(delegate.findUnique).toHaveBeenCalledWith({
      where: { id: recordId },
    });
  });

  it('signs the stored image key', async () => {
    const signed = {
      url: 'https://signed.example',
      expiresAt: '2026-11-02T08:15:00.000Z',
    };
    delegate.findUnique.mockResolvedValue({ imageKey: 'captures/a.jpg' });
    storage.getSignedImageUrl.mockResolvedValue(signed);

    await expect(service.getImageUrl(recordId)).resolves.toEqual(signed);
    expect(delegate.findUnique).toHaveBeenCalledWith({
      where: { id: recordId },
      select: { imageKey: true },
    });
    expect(storage.getSignedImageUrl).toHaveBeenCalledWith('captures/a.jpg');
  });

  it.each([
    ['a missing detection', null],
    ['a detection without an image', { imageKey: null }],
  ])('has no image URL for %s', async (_name, found) => {
    delegate.findUnique.mockResolvedValue(found);

    await expect(service.getImageUrl(recordId)).resolves.toBeNull();
    expect(storage.getSignedImageUrl).not.toHaveBeenCalled();
  });

  it('returns the persisted record and flags it as newly created', async () => {
    delegate.create.mockResolvedValue(detection);
    await expect(service.create(detectionInput)).resolves.toEqual({
      detection,
      created: true,
    });
    expect(delegate.create).toHaveBeenCalledWith({
      data: { ...detectionInput, imageKey: null, captureId: null },
    });
  });

  it('links a detection to the capture with the same event ID', async () => {
    captures.findUnique.mockResolvedValue({ id: recordId });
    delegate.create.mockResolvedValue(detection);
    await service.create(detectionInput);
    expect(captures.findUnique).toHaveBeenCalledWith({
      where: { eventId: detectionInput.eventId },
      select: { id: true },
    });
    expect(delegate.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ captureId: recordId }),
    });
  });

  describe('on a unique constraint violation (P2002)', () => {
    beforeEach(() => {
      delegate.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError(
          'Unique constraint violation',
          { code: 'P2002', clientVersion: '7.10.1' },
        ),
      );
    });

    it('returns the existing record for an identical replay', async () => {
      delegate.findUnique.mockResolvedValue(detection);
      await expect(service.create(detectionInput)).resolves.toEqual({
        detection,
        created: false,
      });
      expect(delegate.findUnique).toHaveBeenCalledWith({
        where: { eventId: detectionInput.eventId },
      });
    });

    it('throws a conflict when the replay carries a different payload', async () => {
      delegate.findUnique.mockResolvedValue({
        ...detection,
        speciesLabel: 'Deer',
      });
      await expect(service.create(detectionInput)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('throws a conflict when the existing record cannot be found', async () => {
      delegate.findUnique.mockResolvedValue(null);
      await expect(service.create(detectionInput)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });

  it('translates foreign key violations to bad requests', async () => {
    delegate.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Foreign key violation', {
        code: 'P2003',
        clientVersion: '7.10.1',
      }),
    );
    await expect(service.create(detectionInput)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('preserves other database errors', async () => {
    const error = new Prisma.PrismaClientKnownRequestError(
      'Database request failed',
      { code: 'P2024', clientVersion: '7.10.1' },
    );
    delegate.create.mockRejectedValue(error);
    await expect(service.create(detectionInput)).rejects.toBe(error);
  });
});
