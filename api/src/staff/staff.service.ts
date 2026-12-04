import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { hashPassword } from '../auth/password.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateStaffInput, WorkingHoursInput } from './staff.schemas.js';

// Fields safe to send to the browser (never the password hash).
const STAFF_FIELDS = {
  id: true,
  name: true,
  email: true,
  role: true,
  workingHours: {
    select: { weekday: true, startTime: true, endTime: true },
    orderBy: { weekday: 'asc' },
  },
} satisfies Prisma.UserSelect;

@Injectable()
export class StaffService {
  constructor(private readonly prisma: PrismaService) {}

  list(tenantId: string) {
    return this.prisma.user.findMany({
      where: { tenantId },
      select: STAFF_FIELDS,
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
        select: STAFF_FIELDS,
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
      select: STAFF_FIELDS,
    });
  }
}
