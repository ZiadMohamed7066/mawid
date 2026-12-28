import { AuthLimit } from '../rate-limit.js';
import { Body, Controller, Get, HttpCode, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  loginSchema,
  signupSchema,
  type LoginInput,
  type SignupInput,
} from './auth.schemas.js';
import { AuthService } from './auth.service.js';
import {
  AUTH_COOKIE,
  CurrentUser,
  Public,
  type AuthUser,
} from './decorators.js';

// The token goes in an httpOnly cookie: JavaScript in the browser can't read it, so XSS can't steal it.
export const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days, same as the token
  path: '/',
} as const;

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @AuthLimit()
  @Post('signup')
  async signup(
    @Body({ schema: signupSchema }) body: SignupInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.cookie(AUTH_COOKIE, await this.auth.signup(body), COOKIE_OPTIONS);
    return { ok: true };
  }

  @Public()
  @AuthLimit()
  @Post('login')
  @HttpCode(200) // signing in creates nothing, so 200 not 201
  async login(
    @Body({ schema: loginSchema }) body: LoginInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.cookie(AUTH_COOKIE, await this.auth.login(body), COOKIE_OPTIONS);
    return { ok: true };
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(AUTH_COOKIE, { path: '/' });
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }
}
