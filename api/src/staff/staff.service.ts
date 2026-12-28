import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { hashPassword } from '../auth/password.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DateTime } from 'luxon';
import type {
  CreateStaffInput,
  TimeOffInput,
  WorkingHoursInput,
} from './staff.schemas.js';

// Fields safe to send to the browser (never the password hash).
// A function, so "time off that hasn't ended yet" is measured from the moment of each request.
const staffFields = () =>
  ({
    id: true,
    name: true,
    email: true,
    role: true,
    workingHours: {
      select: { weekday: true, startTime: true, endTime: true },
      orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }],
    },
    timeOff: {
      where: { endsAt: { gt: new Date() } }, // past time off is history, not shown
      select: { id: true, startsAt: true, endsAt: true, reason: true },
      orderBy: { startsAt: 'asc' },
    },
  }) satisfies Prisma.UserSelect;

@Injectable()
export class StaffService {
  constructor(private readonly prisma: PrismaService) {}

  list(tenantId: string) {
    return this.prisma.user.findMany({
      where: { tenantId },
      select: staffFields(),
      orderBy: { createdAt: 'asc' },
    });
  }

  // shortcut: the owner sets a first password and shares it, add email invitations later.
  async create(tenantId: string, input: CreateStaffInput) {
    try {
      return await this.prisma.user.create({
        data: {
          tenantId,
          name: input.name,
          email: input.email,
          role: input.role,
          passwordHash: await hashPassword(input.password),
        },
        select: staffFields(),
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('This email is already used');
      }
      throw error;
    }
  }

  async setWorkingHours(
    tenantId: string,
    staffId: string,
    blocks: WorkingHoursInput,
  ) {
    const staff = await this.prisma.user.findFirst({
      where: { id: staffId, tenantId },
      select: { id: true },
    });
    if (!staff) throw new NotFoundException('Staff member not found');

    // Delete + insert in one transaction: either the whole new schedule is saved or nothing changes.
    await this.prisma.$transaction([
      this.prisma.workingHours.deleteMany({ where: { staffId, tenantId } }),
      this.prisma.workingHours.createMany({
        data: blocks.map((block) => ({ ...block, staffId, tenantId })),
      }),
    ]);
    return this.prisma.user.findUnique({
      where: { id: staffId },
      select: staffFields(),
    });
  }

  /**
   * Block a stretch of time (a holiday, a sick day, a few hours away). from/to are on the clinic's clock.
   * Visits already booked in it are kept, the clinic decides to move or cancel them, so they are returned
   * as `clashes` for the dashboard to list.
   */
  async addTimeOff(tenantId: string, staffId: string, input: TimeOffInput) {
    const staff = await this.prisma.user.findFirst({
      where: { id: staffId, tenantId },
      select: { tenant: { select: { timezone: true } } },
    });
    if (!staff) throw new NotFoundException('Staff member not found');
    const zone = staff.tenant.timezone;
    const startsAt = DateTime.fromISO(input.from, { zone }).toJSDate();
    const endsAt = DateTime.fromISO(input.to, { zone }).toJSDate();

    await this.prisma.timeOff.create({
      data: {
        tenantId,
        staffId,
        startsAt,
        endsAt,
        reason: input.reason || null,
      },
    });
    const clashes = await this.prisma.appointment.findMany({
      where: {
        staffId,
        status: { in: ['BOOKED', 'CONFIRMED'] },
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
      },
      select: { id: true, startsAt: true, patient: { select: { name: true } } },
      orderBy: { startsAt: 'asc' },
    });
    const member = await this.prisma.user.findUnique({
      where: { id: staffId },
      select: staffFields(),
    });
    return { member, clashes };
  }

  async removeTimeOff(tenantId: string, staffId: string, id: string) {
    const { count } = await this.prisma.timeOff.deleteMany({
      where: { id, staffId, tenantId },
    });
    if (!count) throw new NotFoundException('Time off not found');
    return this.prisma.user.findUnique({
      where: { id: staffId },
      select: staffFields(),
    });
  }
}
