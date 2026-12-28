import { InjectQueue } from '@nestjs/bullmq';
import { Controller, Get, Injectable } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  HealthIndicatorService,
} from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import type { Queue } from 'bullmq';
import { Public } from '../auth/decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class DependenciesHealth {
  constructor(
    private readonly indicators: HealthIndicatorService,
    private readonly prisma: PrismaService,
    @InjectQueue('reminders') private readonly queue: Queue,
  ) {}

  // Return nothing from attempt(): its result is copied into the response body.
  database() {
    return this.indicators
      .check('database')
      .attempt(async () => {
        await this.prisma.$queryRaw`SELECT 1`;
      })
      .withTimeout('1s');
  }

  redis() {
    return this.indicators
      .check('redis')
      .attempt(async () => {
        await this.queue.getJobCounts('waiting'); // a real round trip to Redis
      })
      .withTimeout('1s');
  }
}

/**
 * GET /health: the process is up (never touches the database: restarting doesn't fix a database).
 * GET /ready: it can serve, Postgres and Redis answer (503 when one doesn't, and while shutting down).
 */
@Public()
@SkipThrottle()
@Controller()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly deps: DependenciesHealth,
  ) {}

  @Get('health')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([
      () => this.deps.database(),
      () => this.deps.redis(),
    ]);
  }
}
