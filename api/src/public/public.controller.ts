import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  bookSchema,
  slotsQuerySchema,
  type BookInput,
  type SlotsQuery,
} from '../appointments/appointments.schemas.js';
import { Public } from '../auth/decorators.js';
import { WriteLimit } from '../rate-limit.js';
import { PublicService } from './public.service.js';

@Public() // every route here works without login
@Controller('public/:slug')
export class PublicController {
  constructor(private readonly publicService: PublicService) {}

  @Get()
  clinic(@Param('slug') slug: string) {
    return this.publicService.clinic(slug);
  }

  @Get('slots')
  slots(
    @Param('slug') slug: string,
    @Query({ schema: slotsQuerySchema }) query: SlotsQuery,
  ) {
    return this.publicService.slots(slug, query);
  }

  @WriteLimit()
  @Post('book')
  book(
    @Param('slug') slug: string,
    @Body({ schema: bookSchema }) body: BookInput,
  ) {
    return this.publicService.book(slug, body);
  }
}
