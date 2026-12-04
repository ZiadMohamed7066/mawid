import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@prisma/client';

/** The signed-in user, attached to the request by AuthGuard. */
export type AuthUser = { id: string; tenantId: string; role: Role };

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const AUTH_COOKIE = 'mawid_token';

/** @Public() — anyone can call this route, no login needed. */
export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** @Roles(['OWNER', 'ADMIN']) — only these roles may call this route. */
export const Roles = Reflector.createDecorator<Role[]>();

/** @CurrentUser() user: AuthUser — the signed-in user in a controller method. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<Express.Request>().user,
);
