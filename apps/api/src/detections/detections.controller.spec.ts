import type { DetectionStreamService } from './detection-stream.service.js';
import { HttpStatus, NotFoundException } from '@nestjs/common';
import { DetectionsController } from './detections.controller.js';
import { DetectionsService } from './detections.service.js';
import {
  detection,
  detectionInput,
  recordId,
  expectedPage,
  query,
} from '../../test/support/fixtures.js';
import type { Response } from 'express';
import type { PublicUser } from '../auth/public-user.js';

describe('DetectionsController', () => {
  let controller: DetectionsController;
  const service = {
    getAllPublic: vi.fn(),
    getAllAuthenticated: vi.fn(),
    getOnePublic: vi.fn(),
    getOneAuthenticated: vi.fn(),
    create: vi.fn(),
    getImageUrl: vi.fn(),
  };
  const status = vi.fn();
  const res = { status } as unknown as Response;

  beforeEach(() => {
    vi.resetAllMocks();
    controller = new DetectionsController(
      service as unknown as DetectionsService,
      {} as DetectionStreamService,
    );
  });

  const staff: PublicUser = {
    id: recordId,
    name: 'Ada',
    surname: 'Nowak',
    email: 'ada@example.com',
    role: 'DEVELOPER',
  };

  describe.each([
    ['a visitor', undefined, 'getAllPublic', 'getOnePublic'],
    ['a signed-in user', staff, 'getAllAuthenticated', 'getOneAuthenticated'],
  ] as const)('for %s', (_who, user, listMethod, lookupMethod) => {
    it('returns the matching list view', async () => {
      service[listMethod].mockResolvedValue(expectedPage);
      await expect(controller.getAll(query, user)).resolves.toEqual(
        expectedPage,
      );
      expect(service[listMethod]).toHaveBeenCalledExactlyOnceWith(query);
    });

    it('returns the matching view of a record', async () => {
      service[lookupMethod].mockResolvedValue(detection);
      await expect(controller.getOne(recordId, user)).resolves.toEqual(
        detection,
      );
      expect(service[lookupMethod]).toHaveBeenCalledExactlyOnceWith(recordId);
    });

    it('returns 404 for a record the view does not have', async () => {
      service[lookupMethod].mockResolvedValue(null);
      await expect(controller.getOne(recordId, user)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  it('returns the signed image URL', async () => {
    const signed = { url: 'https://signed.example', expiresAt: 'later' };
    service.getImageUrl.mockResolvedValue(signed);
    await expect(controller.getImageUrl(recordId)).resolves.toEqual(signed);
    expect(service.getImageUrl).toHaveBeenCalledExactlyOnceWith(recordId);
  });

  it('returns 404 when there is no image', async () => {
    service.getImageUrl.mockResolvedValue(null);
    await expect(controller.getImageUrl(recordId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('passes creation input to the service', async () => {
    service.create.mockResolvedValue({ detection, created: true });
    await controller.create(detectionInput, res);
    expect(service.create).toHaveBeenCalledExactlyOnceWith(detectionInput);
  });

  it('returns the detection with 201 when it was newly created', async () => {
    service.create.mockResolvedValue({ detection, created: true });
    await expect(controller.create(detectionInput, res)).resolves.toEqual(
      detection,
    );
    expect(status).toHaveBeenCalledExactlyOnceWith(HttpStatus.CREATED);
  });

  it('returns the detection with 200 on an idempotent replay', async () => {
    service.create.mockResolvedValue({ detection, created: false });
    await expect(controller.create(detectionInput, res)).resolves.toEqual(
      detection,
    );
    expect(status).toHaveBeenCalledExactlyOnceWith(HttpStatus.OK);
  });
});
