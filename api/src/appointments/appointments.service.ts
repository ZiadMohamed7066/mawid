import { InjectQueue } from '@nestjs/bullmq';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppointmentStatus, Prisma } from '@prisma/client';
import { Queue } from 'bullmq';
import { Subject } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service.js';
import type { BookInput, SlotsQuery } from './appointments.schemas.js';
import { dayRange, freeSlots, localDate, weekdayOf } from './availability.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The fields the dashboard shows for one appointment (list rows and live events use the same shape). */
const ROW = {
  id: true,
  startsAt: true,
  endsAt: true,
  status: true,
  patient: { select: { name: true, phone: true } },
  service: { select: { nameAr: true, nameEn: true } },
  staff: { select: { id: true, name: true } },
} satisfies Prisma.AppointmentSelect;

type AppointmentRow = Prisma.AppointmentGetPayload<{ select: typeof ROW }>;

/** One change to a clinic's appointments: "booked" = a new booking, "updated" = an existing one changed. */
export type AppointmentChange = {
  tenantId: string;
  type: 'booked' | 'updated';
  appointment: AppointmentRow;
};

@Injectable()
export class AppointmentsService {
  /**
   * Live calendar: emits every change, with the changed appointment, so dashboards update that one row.
   * The dashboard listens through GET /appointments/events (Server-Sent Events).
   * shortcut: in-memory, so it only reaches dashboards connected to this API process; use Redis pub/sub when running several instances.
   */
  readonly changes = new Subject<AppointmentChange>();

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue('reminders') private readonly reminders: Queue,
  ) {}

  /** The clinic's appointments for one day (dashboard calendar). */
  async listForDay(tenantId: string, date: string) {
    const tenant = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
    });
    const { from, to } = dayRange(date, tenant.timezone);
    return this.prisma.appointment.findMany({
      where: { tenantId, startsAt: { gte: from, lt: to } },
      orderBy: { startsAt: 'asc' },
      select: ROW,
    });
  }

  async setStatus(tenantId: string, id: string, status: AppointmentStatus) {
    const { count } = await this.prisma.appointment.updateMany({
      where: { id, tenantId },
      data: { status },
    });
    if (count === 0) throw new NotFoundException('Appointment not found');
    if (status === 'CANCELLED') await this.reminders.remove(id); // no reminder for a cancelled visit
    const appointment = await this.prisma.appointment.findUniqueOrThrow({
      where: { id },
      select: ROW,
    });
    this.changes.next({ tenantId, type: 'updated', appointment });
    return { id, status };
  }

  /** Free start times for a service with a staff member on a date. */
  async freeSlots(tenantId: string, query: SlotsQuery) {
    const tenant = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
    });
    const service = await this.prisma.service.findFirst({
      where: { id: query.serviceId, tenantId },
    });
    if (!service) throw new NotFoundException('Service not found');
    const staff = await this.prisma.user.findFirst({
      where: { id: query.staffId, tenantId },
      select: { id: true },
    });
    if (!staff) throw new NotFoundException('Staff member not found');

    const { from, to } = dayRange(query.date, tenant.timezone);
    const [blocks, busy] = await Promise.all([
      this.prisma.workingHours.findMany({
        where: {
          tenantId,
          staffId: staff.id,
          weekday: weekdayOf(query.date, tenant.timezone),
        },
      }),
      this.prisma.appointment.findMany({
        where: {
          staffId: staff.id,
          status: { not: 'CANCELLED' },
          startsAt: { lt: to },
          endsAt: { gt: from },
        },
        select: { startsAt: true, endsAt: true },
      }),
    ]);

    const slots = freeSlots({
      date: query.date,
      timezone: tenant.timezone,
      blocks,
      durationMin: service.durationMin,
      busy,
      now: new Date(),
    });
    return { service, slots };
  }

  async book(tenantId: string, input: BookInput) {
    const tenant = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
    });
    const startsAt = new Date(input.startsAt);

    // Only accept a time that is really free right now (inside working hours, not taken, not past).
    const { service, slots } = await this.freeSlots(tenantId, {
      serviceId: input.serviceId,
      staffId: input.staffId,
      date: localDate(startsAt, tenant.timezone),
    });
    if (!slots.includes(startsAt.toISOString()))
      throw new ConflictException('This time is no longer available');

    const patient = await this.prisma.patient.upsert({
      where: { tenantId_phone: { tenantId, phone: input.patient.phone } },
      create: { tenantId, ...input.patient },
      update: { name: input.patient.name, email: input.patient.email },
    });

    let appointment;
    try {
      appointment = await this.prisma.appointment.create({
        data: {
          tenantId,
          staffId: input.staffId,
          serviceId: service.id,
          patientId: patient.id,
          startsAt,
          endsAt: new Date(startsAt.getTime() + service.durationMin * 60_000),
        },
        select: ROW,
      });
    } catch (error) {
      // Two people booked the same slot at the same moment: the database constraint rejected the second one.
      if (isOverlapError(error))
        throw new ConflictException('This time is no longer available');
      throw error;
    }

    // Email reminder 24h before. If the visit is sooner than that, it is sent right away.
    await this.reminders.add(
      'send',
      { appointmentId: appointment.id },
      {
        jobId: appointment.id, // lets us remove it if the appointment is cancelled
        delay: Math.max(0, startsAt.getTime() - DAY_MS - Date.now()),
        attempts: 3,
        backoff: { type: 'exponential', delay: 60_000 },
        removeOnComplete: true,
      },
    );
    this.changes.next({ tenantId, type: 'booked', appointment }); // open dashboards of this clinic show it now
    const { id, endsAt, status } = appointment;
    return { id, startsAt, endsAt, status }; // the patient's page needs no more than this
  }
}

// Postgres error 23P01 = exclusion constraint violated (Appointment_no_overlap in the migration).
export function isOverlapError(error: unknown) {
  return error instanceof Prisma.PrismaClientUnknownRequestError
    ? error.message.includes('Appointment_no_overlap')
    : error instanceof Prisma.PrismaClientKnownRequestError &&
        JSON.stringify(error.meta).includes('23P01');
}
