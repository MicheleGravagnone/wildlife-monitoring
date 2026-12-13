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

describe('DetectionsController', () => {
  let controller: DetectionsController;
  const service = {
    getAll: vi.fn(),
    getOne: vi.fn(),
    create: vi.fn(),
    getImageUrl: vi.fn(),
  };
  const status = vi.fn();
  const res = { status } as unknown as Response;

  beforeEach(() => {
    vi.resetAllMocks();
    controller = new DetectionsController(
      service as unknown as DetectionsService,
    );
  });

  it('returns the service list', async () => {
    service.getAll.mockResolvedValue(expectedPage);
    await expect(controller.getAll(query)).resolves.toEqual(expectedPage);
    expect(service.getAll).toHaveBeenCalledExactlyOnceWith(query);
  });

  it('looks up the requested record', async () => {
    service.getOne.mockResolvedValue(detection);
    await expect(controller.getOne(recordId)).resolves.toEqual(detection);
    expect(service.getOne).toHaveBeenCalledExactlyOnceWith(recordId);
  });

  it('returns 404 for a missing record', async () => {
    service.getOne.mockResolvedValue(null);
    await expect(controller.getOne(recordId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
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
