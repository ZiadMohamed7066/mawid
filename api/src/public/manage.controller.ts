import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { AppointmentsService } from '../appointments/appointments.service.js';
import { validManageToken } from '../appointments/manage-token.js';
import { Public } from '../auth/decorators.js';

const rescheduleSchema = z.object({ startsAt: z.iso.datetime() }); // one of the free slots
type RescheduleInput = z.infer<typeof rescheduleSchema>;

/**
 * The patient's "manage my booking" page, opened from the link in their emails (no login).
 * A wrong token gets the same 404 as a missing appointment, so the API never says which ids exist.
 */
@Public()
@Controller('manage/:id/:token')
export class ManageController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get()
  async view(@Param('id') id: string, @Param('token') token: string) {
    this.check(id, token);
    const appointment = await this.appointments.forPatient(id);
    if (!appointment) throw new NotFoundException('Appointment not found');
    return appointment;
  }

  @Post('cancel')
  cancel(@Param('id') id: string, @Param('token') token: string) {
    this.check(id, token);
    return this.appointments.cancelByPatient(id);
  }

  @Post('reschedule')
  reschedule(
    @Param('id') id: string,
    @Param('token') token: string,
    @Body({ schema: rescheduleSchema }) body: RescheduleInput,
  ) {
    this.check(id, token);
    return this.appointments.rescheduleByPatient(id, body.startsAt);
  }

  private check(id: string, token: string) {
    if (!validManageToken(id, token))
      throw new NotFoundException('Appointment not found');
  }
}
