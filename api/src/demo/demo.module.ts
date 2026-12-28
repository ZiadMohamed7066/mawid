import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { DemoController } from './demo.controller.js';
import { DemoProcessor } from './demo.processor.js';

/** The public demo: one-click login and a nightly reset. Loaded only when DEMO_MODE=true. */
@Module({
  imports: [
    AuthModule,
    PrismaModule,
    BullModule.registerQueue({ name: 'demo' }),
  ],
  controllers: [DemoController],
  providers: [DemoProcessor],
})
export class DemoModule {}
