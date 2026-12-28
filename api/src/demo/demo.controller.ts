import { Body, Controller, Get, HttpCode, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { COOKIE_OPTIONS } from '../auth/auth.controller.js';
import { AuthService } from '../auth/auth.service.js';
import { AUTH_COOKIE, Public } from '../auth/decorators.js';
import { AuthLimit } from '../rate-limit.js';
import { DEMO_CLINICS } from './demo-data.js';

const demoLoginSchema = z.object({
  clinic: z.enum(
    DEMO_CLINICS.map((c) => c.key) as ['riyadh', 'dubai', 'cairo'],
  ),
});
type DemoLoginInput = z.infer<typeof demoLoginSchema>;

/** One-click access to the demo clinics. Only exists when DEMO_MODE=true (see app.module.ts). */
@Public()
@Controller('demo')
export class DemoController {
  constructor(private readonly auth: AuthService) {}

  /** The demo clinics, for the "try a demo clinic" buttons on the login page. */
  @Get('clinics')
  clinics() {
    return DEMO_CLINICS.map(({ key, slug, name, timezone }) => ({
      key,
      slug,
      name,
      timezone,
    }));
  }

  /** Signs in as the clinic's owner, with the same cookie as a normal login. */
  @AuthLimit()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body({ schema: demoLoginSchema }) body: DemoLoginInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    const slug = DEMO_CLINICS.find((c) => c.key === body.clinic)!.slug;
    res.cookie(AUTH_COOKIE, await this.auth.demoLogin(slug), COOKIE_OPTIONS);
    return { ok: true };
  }
}
