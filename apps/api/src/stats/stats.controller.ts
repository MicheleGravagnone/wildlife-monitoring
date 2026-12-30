import { Controller, Get, Query } from '@nestjs/common';
import { StatsService } from './stats.service.js';
import {
  dailyQuerySchema,
  hourlyQuerySchema,
  parkStatsQuerySchema,
  speciesStatsQuerySchema,
  summaryQuerySchema,
} from './stats-query.dto.js';
import type {
  DailyQueryDto,
  HourlyQueryDto,
  ParkStatsQueryDto,
  SpeciesStatsQueryDto,
  SummaryQueryDto,
} from './stats-query.dto.js';

/** Public: every figure is an aggregate over IDENTIFIED detections */
@Controller('stats')
export class StatsController {
  constructor(private readonly statsService: StatsService) {}

  @Get('summary')
  summary(@Query({ schema: summaryQuerySchema }) dto: SummaryQueryDto) {
    return this.statsService.summary(dto);
  }

  @Get('species')
  species(
    @Query({ schema: speciesStatsQuerySchema }) dto: SpeciesStatsQueryDto,
  ) {
    return this.statsService.species(dto);
  }

  @Get('parks')
  parks(@Query({ schema: parkStatsQuerySchema }) dto: ParkStatsQueryDto) {
    return this.statsService.parks(dto);
  }

  @Get('daily')
  daily(@Query({ schema: dailyQuerySchema }) dto: DailyQueryDto) {
    return this.statsService.daily(dto);
  }

  @Get('hourly-activity')
  hourlyActivity(@Query({ schema: hourlyQuerySchema }) dto: HourlyQueryDto) {
    return this.statsService.hourlyActivity(dto);
  }
}
