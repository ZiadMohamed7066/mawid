import { InjectQueue } from '@nestjs/bullmq';
import {
  BeforeApplicationShutdown,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AppointmentStatus, Prisma } from '@prisma/client';
import { Queue } from 'bullmq';
import { DateTime } from 'luxon';
import { Subject } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service.js';
import { acrossTenants } from '../prisma/tenant-scope.js';
import {
  canChangeStatus,
  type BookInput,
  type DayQuery,
  type MoveInput,
  type SlotsQuery,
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
// A queue call that takes longer than this is given up (Redis down or unreachable); see queueSafely.
const QUEUE_TIMEOUT_MS = 2_000;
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
export class AppointmentsService implements BeforeApplicationShutdown {
  /**
   * Live calendar: emits every change, with the changed appointment, so dashboards update that one row.
   * The dashboard listens through GET /appointments/events (Server-Sent Events).
   * shortcut: in-memory, so it only reaches dashboards connected to this API process; use Redis pub/sub when running several instances.
   */
  readonly changes = new Subject<AppointmentChange>();
  private readonly logger = new Logger(AppointmentsService.name);

  /** Ends the open live streams, or one connected dashboard keeps the server from shutting down. */
  beforeApplicationShutdown() {
    this.changes.complete();
  }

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
    const current = await this.prisma.appointment.findFirst({
      where: { id, tenantId },
      select: { status: true, startsAt: true },
    });
    if (!current) throw new NotFoundException('Appointment not found');
    if (!canChangeStatus(current.status, status))
      throw new ConflictException(
        `Cannot change status from ${current.status} to ${status}`,
      );
    const restoring = current.status === 'CANCELLED' && status === 'BOOKED';
    if (restoring && current.startsAt <= new Date())
      throw new ConflictException('Only upcoming appointments can be restored');

    try {
      // `status: current.status` makes this a compare-and-set: a change made in between gives count 0.
      const { count } = await this.prisma.appointment.updateMany({
        where: { id, tenantId, status: current.status },
        data: { status },
      });
      if (count === 0)
        throw new ConflictException('The appointment just changed, try again');
    } catch (error) {
      // Restoring a cancelled visit whose time was booked by someone else meanwhile.
      if (isOverlapError(error))
        throw new ConflictException('This time is no longer available');
      throw error;
    }

    if (status === 'CANCELLED')
      await this.queueSafely(() => this.reminders.remove(id)); // no reminder for a cancelled visit
    if (restoring)
      await this.queueSafely(() => this.scheduleReminder(id, current.startsAt));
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
    const overlapsDay = { startsAt: { lt: to }, endsAt: { gt: from } };
    const [blocks, visits, timeOff] = await Promise.all([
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
          ...overlapsDay,
        },
        select: { startsAt: true, endsAt: true },
      }),
      this.prisma.timeOff.findMany({
        where: { staffId: staff.id, ...overlapsDay },
        select: { startsAt: true, endsAt: true },
      }),
    ]);

    const slots = freeSlots({
      date: query.date,
      timezone: tenant.timezone,
      blocks,
      durationMin: service.durationMin,
      busy: [...visits, ...timeOff], // time off blocks a slot just like a booked visit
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
    // The booking is saved: an email that can't be queued now must not turn it into an error
    // (the patient would retry and get "no longer available"). The reconcile job catches up later.
    await this.queueSafely(() =>
      this.reminders.add('booked', { appointmentId: appointment.id }, RETRY),
    );
    await this.queueSafely(() =>
      this.scheduleReminder(appointment.id, startsAt),
    );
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
    const off = await this.prisma.timeOff.count({
      where: {
        staffId: current.staffId,
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
      },
    });
    if (off) throw new ConflictException('The doctor is off at this time');

    return this.applyMove(tenantId, id, startsAt, endsAt, false);
  }

  /** The clinic of an appointment: the patient's link names the visit, not the clinic. */
  async clinicOf(id: string) {
    const row = await acrossTenants(() =>
      this.prisma.appointment.findUnique({
        where: { id },
        select: { tenantId: true },
      }),
    );
    return row?.tenantId;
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
    await this.queueSafely(() => this.scheduleReminder(id, startsAt));
    // Tell the patient right away (sent by ReminderProcessor, which skips patients without email).
    await this.queueSafely(() =>
      this.reminders.add('moved', { appointmentId: id }, RETRY),
    );
    this.changes.next({ tenantId, type: 'updated', appointment, byPatient });
    return appointment;
  }

  /**
   * Email reminder 24h before; replaces an older one. A visit less than 24h away gets none: the
   * "booked" or "moved" email the patient just got already gives the time.
   */
  /**
   * Safety net, run every hour by ReminderProcessor: an upcoming visit more than 24h away must have
   * its reminder job. One can be missing if Redis was down when it was booked, moved or restored.
   * Returns how many were queued again.
   */
  async reconcileReminders(now = new Date()) {
    const upcoming = await this.prisma.appointment.findMany({
      where: {
        status: { in: ['BOOKED', 'CONFIRMED'] },
        startsAt: {
          gt: new Date(now.getTime() + DAY_MS),
          lt: new Date(now.getTime() + 90 * DAY_MS),
        },
      },
      select: { id: true, startsAt: true },
    });
    let queued = 0;
    for (const { id, startsAt } of upcoming) {
      if (await this.reminders.getJob(id)) continue;
      await this.scheduleReminder(id, startsAt);
      queued++;
    }
    if (queued) this.logger.warn(`Queued ${queued} missing reminder(s)`);
    return queued;
  }

  async scheduleReminder(appointmentId: string, startsAt: Date) {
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

  /**
   * Runs a queue call, but never lets it fail or hang the request: the database change it follows
   * is already saved. A missed job is logged; ReminderProcessor's hourly "reconcile" job queues
   * reminders that are missing for upcoming visits.
   */
  private async queueSafely(call: () => Promise<unknown>) {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        call(),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('queue timeout')),
            QUEUE_TIMEOUT_MS,
          );
        }),
      ]);
    } catch (error) {
      this.logger.error(`Email job not queued: ${(error as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Postgres SQLSTATE 23P01 = exclusion constraint violated (Appointment_no_overlap in the migration).
 * Prisma has no own code for it: it reaches us as an "unknown" error whose text carries the
 * Postgres code, or as a known error with the code in `meta`. We match the SQLSTATE, which
 * Postgres guarantees, not the wording or the constraint name.
 */
export function isOverlapError(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError)
    return (
      error.meta?.code === '23P01' ||
      JSON.stringify(error.meta).includes('23P01')
    );
  return (
    error instanceof Prisma.PrismaClientUnknownRequestError &&
    /\b23P01\b/.test(error.message)
  );
}
