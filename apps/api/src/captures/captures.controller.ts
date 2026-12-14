import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CapturesService, isJpeg } from './captures.service.js';
import type { CaptureAccepted } from './captures.service.js';
import { createCaptureSchema } from './dto/create-capture.dto.js';
import type { CreateCaptureDto } from './dto/create-capture.dto.js';
import { RequireServiceToken } from '../auth/require-service-token.decorator.js';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

@Controller('captures')
export class CapturesController {
  constructor(private readonly capturesService: CapturesService) {}

  @Post()
  @RequireServiceToken('ingestion')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseInterceptors(
    FileInterceptor('image', {
      limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
    }),
  )
  create(
    @Body({ schema: createCaptureSchema }) dto: CreateCaptureDto,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<CaptureAccepted> {
    if (!file || !isJpeg(file.buffer)) {
      throw new BadRequestException('A JPEG file is required in "image"');
    }
    return this.capturesService.ingest(dto, file.buffer);
  }
}
