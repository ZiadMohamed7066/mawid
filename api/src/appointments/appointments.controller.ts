import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import {
  dayQuerySchema,
  statusSchema,
  type StatusInput,
} from './appointments.schemas.js';
import { AppointmentsService } from './appointments.service.js';

@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: dayQuerySchema }) query: { date: string },
  ) {
    return this.appointments.listForDay(user.tenantId, query.date);
  }

  @Patch(':id/status')
  setStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: statusSchema }) body: StatusInput,
  ) {
    return this.appointments.setStatus(user.tenantId, id, body.status);
  }
}
