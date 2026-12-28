import { Injectable, NotFoundException } from '@nestjs/common';
import { AppointmentsService } from '../appointments/appointments.service.js';
import type {
  BookInput,
  SlotsQuery,
} from '../appointments/appointments.schemas.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { enterTenant } from '../prisma/tenant-scope.js';

// What patients see without logging in. The clinic is found by its slug in the URL.
@Injectable()
export class PublicService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly appointments: AppointmentsService,
  ) {}

  async clinic(slug: string) {
    const clinic = await this.prisma.tenant.findUnique({
      where: { slug },
      select: {
        name: true,
        timezone: true,
        services: {
          select: {
            id: true,
            nameAr: true,
            nameEn: true,
            durationMin: true,
            price: true,
          },
        },
        // only people who have working hours can be booked
        users: {
          where: { workingHours: { some: {} } },
          select: { id: true, name: true },
        },
      },
    });
    if (!clinic) throw new NotFoundException('Clinic not found');
    const { users, ...rest } = clinic;
    return { ...rest, staff: users };
  }

  async slots(slug: string, query: SlotsQuery) {
    const { slots } = await this.appointments.freeSlots(
      await this.tenantId(slug),
      query,
    );
    return slots;
  }

  async book(slug: string, input: BookInput) {
    return this.appointments.book(await this.tenantId(slug), input);
  }

  private async tenantId(slug: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (!tenant) throw new NotFoundException('Clinic not found');
    enterTenant(tenant.id); // the rest of this request only sees this clinic
    return tenant.id;
  }
}
