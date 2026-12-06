import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { ManageController } from './manage.controller.js';
import { PublicController } from './public.controller.js';
import { PublicService } from './public.service.js';

@Module({
  imports: [PrismaModule, AppointmentsModule],
  controllers: [PublicController, ManageController],
  providers: [PublicService],
})
export class PublicModule {}
