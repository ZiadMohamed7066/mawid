import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';
import { acrossTenants, enterTenant } from '../prisma/tenant-scope.js';
import { AUTH_COOKIE, IS_PUBLIC, Roles } from './decorators.js';

// Runs before EVERY route (registered globally in auth.module.ts).
// 401 = not signed in. 403 = signed in, but your role is not allowed here.
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets))
      return true;

    const request = context.switchToHttp().getRequest<Request>();
    const token: string | undefined = request.cookies?.[AUTH_COOKIE];
    if (!token) throw new UnauthorizedException();

    let userId: string;
    try {
      userId = (await this.jwt.verifyAsync<{ sub: string }>(token)).sub;
    } catch {
      throw new UnauthorizedException(); // expired or tampered token
    }

    // Load the user on every request, so a deleted user or a changed role takes effect immediately.
    // The clinic isn't known yet (it comes from this row), so this one read looks across clinics.
    const user = await acrossTenants(() =>
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, tenantId: true, role: true },
      }),
    );
    if (!user) throw new UnauthorizedException();
    request.user = user;
    enterTenant(user.tenantId); // from here on, every query is limited to this clinic

    const allowedRoles = this.reflector.getAllAndOverride(Roles, targets);
    if (allowedRoles && !allowedRoles.includes(user.role))
      throw new ForbiddenException();
    return true;
  }
}
