import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { PrismaModule } from '../prisma/prisma.module.js';
import { DependenciesHealth, HealthController } from './health.controller.js';

@Module({
  imports: [
    // On SIGTERM /ready answers 503 for 2 s before Nest closes, so the proxy stops sending traffic first.
    TerminusModule.forRoot({ gracefulShutdownTimeoutMs: 2000 }),
    PrismaModule,
    BullModule.registerQueue({ name: 'reminders' }),
  ],
  controllers: [HealthController],
  providers: [DependenciesHealth],
})
export class HealthModule {}
