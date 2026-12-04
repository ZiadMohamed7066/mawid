import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AppointmentsController } from './appointments.controller.js';
import { AppointmentsService } from './appointments.service.js';
import { ReminderProcessor } from './reminder.processor.js';

@Module({
  imports: [PrismaModule, BullModule.registerQueue({ name: 'reminders' })],
  controllers: [AppointmentsController],
  providers: [AppointmentsService, ReminderProcessor],
  exports: [AppointmentsService], // the public booking page uses it too
})
export class AppointmentsModule {}
