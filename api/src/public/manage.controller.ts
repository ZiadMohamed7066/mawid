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
import {
  manageLinkOpen,
  validManageToken,
} from '../appointments/manage-token.js';
import { Public } from '../auth/decorators.js';
import { enterTenant } from '../prisma/tenant-scope.js';
import { WriteLimit } from '../rate-limit.js';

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
    await this.check(id, token);
    const appointment = await this.appointments.forPatient(id);
    // An old link (a week after the visit) gets the same 404: nothing left to see or change.
    if (!appointment || !manageLinkOpen(appointment.endsAt))
      throw new NotFoundException('Appointment not found');
    return appointment;
  }

  @WriteLimit()
  @Post('cancel')
  async cancel(@Param('id') id: string, @Param('token') token: string) {
    await this.check(id, token);
    return this.appointments.cancelByPatient(id);
  }

  @WriteLimit()
  @Post('reschedule')
  async reschedule(
    @Param('id') id: string,
    @Param('token') token: string,
    @Body({ schema: rescheduleSchema }) body: RescheduleInput,
  ) {
    await this.check(id, token);
    return this.appointments.rescheduleByPatient(id, body.startsAt);
  }

  /** A valid link opens its visit's clinic for the rest of the request; anything else is a 404. */
  private async check(id: string, token: string) {
    if (!validManageToken(id, token))
      throw new NotFoundException('Appointment not found');
    const tenantId = await this.appointments.clinicOf(id);
    if (!tenantId) throw new NotFoundException('Appointment not found');
    enterTenant(tenantId);
  }
}
