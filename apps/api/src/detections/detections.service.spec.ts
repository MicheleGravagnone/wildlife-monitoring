import type { DetectionStreamService } from './detection-stream.service.js';
import {
  BadRequestException,
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { DetectionsService } from './detections.service.js';
import {
  authenticatedDetectionSelect,
  publicDetectionSelect,
} from './detection-views.js';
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
    aggregate: vi.fn(),
  };
  const captures = { findUnique: vi.fn() };
  const deployments = { findUnique: vi.fn() };
  const storage = { getSignedImageUrl: vi.fn() };
  const stream = { publish: vi.fn() };
  let service: DetectionsService;

  beforeEach(() => {
    vi.resetAllMocks();
    service = new DetectionsService(
      {
        detection: delegate,
        capture: captures,
        deployment: deployments,
      } as unknown as PrismaService,
      storage as unknown as StorageService,
      stream as unknown as DetectionStreamService,
    );
  });

  const publicRecord = {
    id: recordId,
    capturedAt: detection.capturedAt,
    speciesLabel: 'Red fox',
    deployment: { parkName: 'Test park' },
  };
  const publicView = {
    id: recordId,
    capturedAt: detection.capturedAt,
    speciesLabel: 'Red fox',
    parkName: 'Test park',
    // 08:00 UTC on 2 November is more than an hour after sunrise in Łódź
    timeOfDay: 'day',
  };
  const { captureId: _captureId, imageKey: _imageKey, ...stored } = detection;
  const staffRecord = {
    ...stored,
    imageKey: null,
    deployment: {
      name: 'North trail',
      parkName: 'Test park',
      latitude: 51.7592,
      longitude: 19.456,
      sensorId: recordId,
      sensor: { deviceId: 'esp32-test-001' },
    },
  };
  const staffView = {
    ...stored,
    hasImage: false,
    latitude: 51.7592,
    longitude: 19.456,
    parkName: 'Test park',
    deploymentName: 'North trail',
    sensorId: recordId,
    deviceId: 'esp32-test-001',
    timeOfDay: 'day',
  };
  const newestFirst = [{ capturedAt: 'desc' }, { id: 'desc' }];

  describe('the public view', () => {
    const where = { classificationStatus: 'IDENTIFIED' };

    it('lists and counts only identified detections', async () => {
      delegate.findMany.mockResolvedValue([publicRecord]);
      delegate.count.mockResolvedValue(11);

      await expect(
        service.getAllPublic({ page: 2, pageSize: 10, sort: 'newest' }),
      ).resolves.toStrictEqual({
        items: [publicView],
        page: 2,
        pageSize: 10,
        total: 11,
      });
      expect(delegate.findMany).toHaveBeenCalledWith({
        where: { AND: [where] },
        select: publicDetectionSelect,
        orderBy: newestFirst,
        skip: 10,
        take: 10,
      });
      expect(delegate.count).toHaveBeenCalledWith({ where: { AND: [where] } });
    });

    it('reads the stored span for timeOfDay without from and to', async () => {
      delegate.findMany.mockResolvedValue([]);
      delegate.count.mockResolvedValue(0);
      delegate.aggregate.mockResolvedValue({
        _min: { capturedAt: new Date('2026-06-21T05:00:00.000Z') },
        _max: { capturedAt: new Date('2026-06-21T06:00:00.000Z') },
      });

      await service.getAllPublic({
        page: 1,
        pageSize: 10,
        sort: 'newest',
        timeOfDay: ['dawn'],
      });

      expect(delegate.aggregate).toHaveBeenCalledOnce();
      const { where } = delegate.findMany.mock.calls[0][0];
      expect(where.AND).toContainEqual({ OR: expect.any(Array) });
    });

    it('skips the span lookup when from and to are given', async () => {
      delegate.findMany.mockResolvedValue([]);
      delegate.count.mockResolvedValue(0);

      await service.getAllPublic({
        page: 1,
        pageSize: 10,
        sort: 'newest',
        timeOfDay: ['night'],
        from: new Date('2026-06-21T00:00:00.000Z'),
        to: new Date('2026-06-22T00:00:00.000Z'),
      });

      expect(delegate.aggregate).not.toHaveBeenCalled();
    });

    it('looks up only an identified detection', async () => {
      delegate.findUnique.mockResolvedValue(publicRecord);

      await expect(service.getOnePublic(recordId)).resolves.toStrictEqual(
        publicView,
      );
      expect(delegate.findUnique).toHaveBeenCalledWith({
        where: { id: recordId, ...where },
        select: publicDetectionSelect,
      });
    });

    it('drops fields the view does not list', async () => {
      delegate.findUnique.mockResolvedValue({
        ...staffRecord,
        captureId: recordId,
        imageKey: 'captures/a.jpg',
      });

      await expect(service.getOnePublic(recordId)).resolves.toStrictEqual(
        publicView,
      );
    });
  });

  describe('the authenticated view', () => {
    it('lists detections of every status', async () => {
      delegate.findMany.mockResolvedValue([staffRecord]);
      delegate.count.mockResolvedValue(1);

      await expect(
        service.getAllAuthenticated({ page: 2, pageSize: 10, sort: 'newest' }),
      ).resolves.toStrictEqual({
        items: [staffView],
        page: 2,
        pageSize: 10,
        total: 1,
      });
      expect(delegate.findMany).toHaveBeenCalledWith({
        where: { AND: [] },
        select: authenticatedDetectionSelect,
        orderBy: newestFirst,
        skip: 10,
        take: 10,
      });
      expect(delegate.count).toHaveBeenCalledWith({ where: { AND: [] } });
    });

    it('reports an image without exposing its key', async () => {
      delegate.findUnique.mockResolvedValue({
        ...staffRecord,
        imageKey: 'captures/a.jpg',
      });

      await expect(
        service.getOneAuthenticated(recordId),
      ).resolves.toStrictEqual({ ...staffView, hasImage: true });
      expect(delegate.findUnique).toHaveBeenCalledWith({
        where: { id: recordId },
        select: authenticatedDetectionSelect,
      });
    });
  });

  it.each(['getOnePublic', 'getOneAuthenticated'] as const)(
    '%s preserves a missing result',
    async (method) => {
      delegate.findUnique.mockResolvedValue(null);
      await expect(service[method](recordId)).resolves.toBeNull();
    },
  );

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

  it('rejects a capture older than its deployment', async () => {
    deployments.findUnique.mockResolvedValue({
      installedAt: new Date(Date.parse(detectionInput.capturedAt) + 1),
    });
    await expect(service.create(detectionInput)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    expect(delegate.create).not.toHaveBeenCalled();
  });

  it('accepts a capture taken at the moment of installation', async () => {
    deployments.findUnique.mockResolvedValue({
      installedAt: new Date(detectionInput.capturedAt),
    });
    delegate.create.mockResolvedValue(detection);
    await expect(service.create(detectionInput)).resolves.toMatchObject({
      created: true,
    });
  });

  it('returns the persisted record and flags it as newly created', async () => {
    delegate.create.mockResolvedValue(detection);
    await expect(service.create(detectionInput)).resolves.toEqual({
      detection,
      created: true,
    });
    expect(stream.publish).toHaveBeenCalledExactlyOnceWith(detection.id);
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
