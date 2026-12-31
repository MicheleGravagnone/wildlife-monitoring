import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import type { UUID } from 'node:crypto';
import { DeploymentsService } from './deployments.service.js';
import type { CreateDeploymentDto } from './dto/create-deployment.dto.js';
import type { Deployment } from '../generated/prisma/client.js';
import { createDeploymentSchema } from './dto/create-deployment.dto.js';
import { RequireServiceToken } from '../auth/require-service-token.decorator.js';
import { RequireSession } from '../auth/require-session.decorator.js';

import type { Page } from '../pagination.js';
import { listDeploymentsQuerySchema } from './dto/list-deployments-query.dto.js';
import type { ListDeploymentsQueryDto } from './dto/list-deployments-query.dto.js';

@Controller('deployments')
export class DeploymentsController {
  constructor(private readonly deploymentsService: DeploymentsService) {}

  @Get()
  @RequireSession()
  getAll(
    @Query({ schema: listDeploymentsQuerySchema }) dto: ListDeploymentsQueryDto,
  ): Promise<Page<Deployment>> {
    return this.deploymentsService.getAll(dto);
  }

  @Get(':id')
  @RequireSession()
  async getOne(
    @Param('id', { schema: z.uuid() }) id: UUID,
  ): Promise<Deployment> {
    const deployment = await this.deploymentsService.getOne(id);
    if (deployment == null) {
      throw new NotFoundException('Deployment not found');
    }
    return deployment;
  }

  @Post()
  @RequireServiceToken('provisioning')
  create(
    @Body({ schema: createDeploymentSchema }) dto: CreateDeploymentDto,
  ): Promise<Deployment> {
    return this.deploymentsService.create(dto);
  }
}
