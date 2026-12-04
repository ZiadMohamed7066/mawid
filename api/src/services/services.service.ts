import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateServiceInput,
  UpdateServiceInput,
} from './services.schemas.js';

// "Services" here = what the clinic offers (checkup, cleaning...), not a Nest service.
// Every query includes tenantId, so one clinic can never read or change another clinic's data.
@Injectable()
export class ServicesService {
  constructor(private readonly prisma: PrismaService) {}

  list(tenantId: string) {
    return this.prisma.service.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'asc' },
    });
  }

  create(tenantId: string, input: CreateServiceInput) {
    return this.prisma.service.create({ data: { ...input, tenantId } });
  }

  async update(tenantId: string, id: string, input: UpdateServiceInput) {
    // updateMany lets us filter by id AND tenantId; count 0 means "not yours or doesn't exist".
    const { count } = await this.prisma.service.updateMany({
      where: { id, tenantId },
      data: input,
    });
    if (count === 0) throw new NotFoundException('Service not found');
    return this.prisma.service.findUnique({ where: { id } });
  }

  async remove(tenantId: string, id: string) {
    try {
      const { count } = await this.prisma.service.deleteMany({
        where: { id, tenantId },
      });
      if (count === 0) throw new NotFoundException('Service not found');
    } catch (error) {
      // P2003 = foreign key failed: appointments still use this service
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new ConflictException(
          'This service has appointments and cannot be deleted',
        );
      }
      throw error;
    }
  }
}
