import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PublicController } from './public.controller.js';
import { PublicService } from './public.service.js';

@Module({
  imports: [PrismaModule, AppointmentsModule],
  controllers: [PublicController],
  providers: [PublicService],
})
export class PublicModule {}
