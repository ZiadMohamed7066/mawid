import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import type { LoginInput, SignupInput } from './auth.schemas.js';
import { hashPassword, verifyPassword } from './password.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  /** Creates the clinic and its owner together (one transaction), returns a login token. */
  async signup(input: SignupInput) {
    try {
      const user = await this.prisma.user.create({
        data: {
          name: input.name,
          email: input.email,
          passwordHash: await hashPassword(input.password),
          role: 'OWNER',
          tenant: {
            create: {
              name: input.clinicName,
              slug: input.slug,
              timezone: input.timezone,
            },
          },
        },
        select: { id: true },
      });
      return this.jwt.signAsync({ sub: user.id });
    } catch (error) {
      // P2002 = unique constraint failed (email or slug already used)
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'This email or clinic link is already taken',
        );
      }
      throw error;
    }
  }

  async login(input: LoginInput) {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
    });
    // Always check the password, even for an unknown email (see password.ts).
    const passwordOk = await verifyPassword(input.password, user?.passwordHash);
    if (!user || !passwordOk)
      throw new UnauthorizedException('Wrong email or password');
    return this.jwt.signAsync({ sub: user.id });
  }

  me(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        tenant: {
          select: { id: true, name: true, slug: true, timezone: true },
        },
      },
    });
  }
}
