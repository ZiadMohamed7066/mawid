import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  Sse,
  type MessageEvent,
} from '@nestjs/common';
import { filter, map, merge, interval, type Observable } from 'rxjs';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import {
  dayQuerySchema,
  statusSchema,
  type StatusInput,
} from './appointments.schemas.js';
import { AppointmentsService } from './appointments.service.js';

@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: dayQuerySchema }) query: { date: string },
  ) {
    return this.appointments.listForDay(user.tenantId, query.date);
  }

  /**
   * Live calendar (Server-Sent Events): the dashboard keeps this request open and
   * gets a message each time this clinic's appointments change, then reloads the day.
   * shortcut: the stream keeps its user until the browser disconnects; end it on logout once tokens can be revoked.
   */
  @Sse('events')
  events(@CurrentUser() user: AuthUser): Observable<MessageEvent> {
    const changes = this.appointments.changes.pipe(
      filter((tenantId) => tenantId === user.tenantId), // only your own clinic
      map(() => ({ data: { changed: true } })),
    );
    // A comment line every 20s keeps proxies from closing a quiet connection.
    const keepAlive = interval(20_000).pipe(map(() => ({ comment: 'ping' })));
    return merge(changes, keepAlive);
  }

  @Patch(':id/status')
  setStatus(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: statusSchema }) body: StatusInput,
  ) {
    return this.appointments.setStatus(user.tenantId, id, body.status);
  }
}
