import { InjectQueue } from '@nestjs/bullmq';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppointmentStatus, Prisma } from '@prisma/client';
import { Queue } from 'bullmq';
import { DateTime } from 'luxon';
import { Subject } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  BookInput,
  DayQuery,
  MoveInput,
  SlotsQuery,
} from './appointments.schemas.js';
import {
  atLocalTime,
  dayRange,
  freeSlots,
  insideHours,
  localDate,
  weekdayOf,
} from './availability.js';

const DAY_MS = 24 * 60 * 60 * 1000;
// Email jobs: try 3 times (1 min, 2 min apart) if the mail server is down, then forget them.
const RETRY = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 60_000 },
  removeOnComplete: true,
};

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

/**
 * One change to a clinic's appointments: "booked" = a new booking, "updated" = an existing one changed.
 * byPatient = the patient did it from their email link (the dashboard tells the clinic).
 */
export type AppointmentChange = {
  tenantId: string;
  type: 'booked' | 'updated';
  appointment: AppointmentRow;
  byPatient?: boolean;
};

/** An appointment as its patient sees it on the "manage my booking" page. */
const PATIENT_VIEW = {
  id: true,
  startsAt: true,
  endsAt: true,
  status: true,
  patient: { select: { name: true } },
  service: { select: { id: true, nameAr: true, nameEn: true } },
  staff: { select: { id: true, name: true } },
  tenant: { select: { name: true, slug: true, timezone: true } },
} satisfies Prisma.AppointmentSelect;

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

  /** The clinic's appointments for one day, or several days in a row (dashboard day and week views). */
  async list(tenantId: string, { date, days }: DayQuery) {
    const tenant = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
    });
    const lastDay = DateTime.fromISO(date)
      .plus({ days: days - 1 })
      .toISODate()!;
    const { from } = dayRange(date, tenant.timezone);
    const { to } = dayRange(lastDay, tenant.timezone);
    return this.prisma.appointment.findMany({
      where: { tenantId, startsAt: { gte: from, lt: to } },
      orderBy: { startsAt: 'asc' },
      select: ROW,
    });
  }

  async setStatus(
    tenantId: string,
    id: string,
    status: AppointmentStatus,
    byPatient = false,
  ) {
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
    this.changes.next({ tenantId, type: 'updated', appointment, byPatient });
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

    // Confirmation email now (with the link to cancel or change it), reminder 24h before.
    await this.reminders.add(
      'booked',
      { appointmentId: appointment.id },
      RETRY,
    );
    await this.scheduleReminder(appointment.id, startsAt);
    this.changes.next({ tenantId, type: 'booked', appointment }); // open dashboards of this clinic show it now
    const { id, endsAt, status } = appointment;
    return { id, startsAt, endsAt, status }; // the patient's page needs no more than this
  }

  /**
   * Move an upcoming appointment to another day/time with the same doctor (dashboard drag and drop).
   * It keeps its length, must fit in the doctor's working hours, and may not overlap another visit.
   */
  async move(tenantId: string, id: string, input: MoveInput) {
    const current = await this.prisma.appointment.findFirst({
      where: { id, tenantId },
      include: { tenant: { select: { timezone: true } } },
    });
    if (!current) throw new NotFoundException('Appointment not found');
    const now = new Date();
    if (
      !['BOOKED', 'CONFIRMED'].includes(current.status) ||
      current.startsAt <= now
    )
      throw new ConflictException('Only upcoming appointments can be moved');

    const timezone = current.tenant.timezone;
    const startsAt = atLocalTime(input.date, input.time, timezone);
    const endsAt = new Date(
      startsAt.getTime() +
        (current.endsAt.getTime() - current.startsAt.getTime()),
    );
    if (startsAt <= now)
      throw new ConflictException('This time has already passed');
    const blocks = await this.prisma.workingHours.findMany({
      where: {
        tenantId,
        staffId: current.staffId,
        weekday: weekdayOf(input.date, timezone),
      },
    });
    if (
      !insideHours({
        date: input.date,
        timezone,
        blocks,
        start: startsAt,
        end: endsAt,
      })
    )
      throw new ConflictException('This time is outside working hours');

    return this.applyMove(tenantId, id, startsAt, endsAt, false);
  }

  /** The patient's own appointment, opened from the link in their email. */
  forPatient(id: string) {
    return this.prisma.appointment.findUnique({
      where: { id },
      select: PATIENT_VIEW,
    });
  }

  /** The patient cancels from their email link. */
  async cancelByPatient(id: string) {
    const current = await this.upcoming(id);
    await this.setStatus(current.tenantId, id, 'CANCELLED', true);
    return this.forPatient(id);
  }

  /** The patient picks a new time from their email link: only a free slot, like a new booking. */
  async rescheduleByPatient(id: string, startsAtIso: string) {
    const current = await this.upcoming(id);
    const startsAt = new Date(startsAtIso);
    const { timezone } = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: current.tenantId },
    });
    const { slots } = await this.freeSlots(current.tenantId, {
      serviceId: current.serviceId,
      staffId: current.staffId,
      date: localDate(startsAt, timezone),
    });
    if (!slots.includes(startsAt.toISOString()))
      throw new ConflictException('This time is no longer available');
    const length = current.endsAt.getTime() - current.startsAt.getTime();
    const endsAt = new Date(startsAt.getTime() + length);
    await this.applyMove(current.tenantId, id, startsAt, endsAt, true);
    return this.forPatient(id);
  }

  /** An appointment that can still be changed (booked or confirmed, not started yet), else 409. */
  private async upcoming(id: string) {
    const current = await this.prisma.appointment.findUnique({
      where: { id },
    });
    if (!current) throw new NotFoundException('Appointment not found');
    if (
      !['BOOKED', 'CONFIRMED'].includes(current.status) ||
      current.startsAt <= new Date()
    )
      throw new ConflictException('This appointment can no longer be changed');
    return current;
  }

  /** Save the new time, then: reminder follows, patient gets a "moved" email, dashboards update. */
  private async applyMove(
    tenantId: string,
    id: string,
    startsAt: Date,
    endsAt: Date,
    byPatient: boolean,
  ) {
    let appointment;
    try {
      appointment = await this.prisma.appointment.update({
        where: { id },
        data: { startsAt, endsAt },
        select: ROW,
      });
    } catch (error) {
      // The database refuses an overlap with another visit of the same doctor (its own old time does not count).
      if (isOverlapError(error))
        throw new ConflictException('This time is no longer available');
      throw error;
    }
    await this.scheduleReminder(id, startsAt);
    // Tell the patient right away (sent by ReminderProcessor, which skips patients without email).
    await this.reminders.add('moved', { appointmentId: id }, RETRY);
    this.changes.next({ tenantId, type: 'updated', appointment, byPatient });
    return appointment;
  }

  /**
   * Email reminder 24h before; replaces an older one. A visit less than 24h away gets none: the
   * "booked" or "moved" email the patient just got already gives the time.
   */
  private async scheduleReminder(appointmentId: string, startsAt: Date) {
    await this.reminders.remove(appointmentId);
    const delay = startsAt.getTime() - DAY_MS - Date.now();
    if (delay <= 0) return;
    await this.reminders.add(
      'send',
      { appointmentId },
      {
        ...RETRY,
        jobId: appointmentId, // lets us remove it if the appointment is cancelled or moved
        delay,
      },
    );
  }
}

// Postgres error 23P01 = exclusion constraint violated (Appointment_no_overlap in the migration).
export function isOverlapError(error: unknown) {
  return error instanceof Prisma.PrismaClientUnknownRequestError
    ? error.message.includes('Appointment_no_overlap')
    : error instanceof Prisma.PrismaClientKnownRequestError &&
        JSON.stringify(error.meta).includes('23P01');
}
