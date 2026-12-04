import { Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

// Every feature module imports this one to get PrismaService.
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class PrismaModule {}
