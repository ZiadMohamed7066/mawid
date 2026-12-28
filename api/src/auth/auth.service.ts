import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { acrossTenants } from '../prisma/tenant-scope.js';
import type { LoginInput, SignupInput } from './auth.schemas.js';
import { hashPassword, verifyPassword } from './password.js';

/**
 * The booking link made from a clinic name: "Nile Dental Clinic!" -> "nile-dental-clinic".
 * Only a-z and 0-9 are kept, so an Arabic-only name gives "" (the caller then uses "clinic-xxxx").
 */
export function slugFrom(name: string) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-') // spaces, symbols and non-English letters become dashes
    .slice(0, 30)
    .replace(/^-+|-+$/g, ''); // no dash at the start or end
  return slug.length >= 3 ? slug : '';
}

/** 4 random characters to make a link unique, e.g. "3fa2". */
const suffix = () => randomBytes(2).toString('hex');

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  /** Creates the clinic and its owner together (one transaction), returns a login token. */
  async signup(input: SignupInput) {
    const slug = input.slug ?? (await this.freeSlug(input.clinicName));
    const passwordHash = await hashPassword(input.password);
    try {
      // A new clinic and its owner: there is no clinic to scope to yet.
      const user = await acrossTenants(() =>
        this.prisma.user.create({
          data: {
            name: input.name,
            email: input.email,
            passwordHash,
            role: 'OWNER',
            tenant: {
              create: {
                name: input.clinicName,
                slug,
                timezone: input.timezone,
              },
            },
          },
          select: { id: true },
        }),
      );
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

  /**
   * A booking link made from the clinic name that no other clinic uses yet.
   * A clinic that types its own link and picks a taken one gets a 409 instead (it chose that exact link).
   */
  private async freeSlug(clinicName: string) {
    const base = slugFrom(clinicName) || 'clinic';
    let slug = base === 'clinic' ? `clinic-${suffix()}` : base;
    while (
      await this.prisma.tenant.findUnique({
        where: { slug },
        select: { id: true },
      })
    )
      slug = `${base}-${suffix()}`;
    return slug;
  }

  async login(input: LoginInput) {
    // Emails are unique across clinics, and the clinic comes from this row: a cross-clinic read.
    const user = await acrossTenants(() =>
      this.prisma.user.findUnique({ where: { email: input.email } }),
    );
    // Always check the password, even for an unknown email (see password.ts).
    const passwordOk = await verifyPassword(input.password, user?.passwordHash);
    if (!user || !passwordOk)
      throw new UnauthorizedException('Wrong email or password');
    return this.jwt.signAsync({ sub: user.id });
  }

  /** Demo mode only (DemoModule): signs in as the owner of a demo clinic, no password needed. */
  async demoLogin(slug: string) {
    const owner = await acrossTenants(() =>
      this.prisma.user.findFirst({
        where: { role: 'OWNER', tenant: { slug } },
        select: { id: true },
      }),
    );
    if (!owner) throw new NotFoundException('Demo clinic not found');
    return this.jwt.signAsync({ sub: owner.id });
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
