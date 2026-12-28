import { SkipThrottle } from '@nestjs/throttler';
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
import {
  endWith,
  filter,
  ignoreElements,
  interval,
  map,
  merge,
  takeUntil,
  type Observable,
} from 'rxjs';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import {
  dayQuerySchema,
  moveSchema,
  statusSchema,
  type DayQuery,
  type MoveInput,
  type StatusInput,
} from './appointments.schemas.js';
import { AppointmentsService } from './appointments.service.js';

@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: dayQuerySchema }) query: DayQuery,
  ) {
    return this.appointments.list(user.tenantId, query);
  }

  /**
   * Live calendar (Server-Sent Events): the dashboard keeps this request open and
   * gets { type, appointment } each time one of this clinic's appointments changes.
   * shortcut: the stream keeps its user until the browser disconnects; end it on logout once tokens can be revoked.
   */
  @SkipThrottle() // the browser reconnects by itself; one open stream per tab
  @Sse('events')
  events(@CurrentUser() user: AuthUser): Observable<MessageEvent> {
    const changes = this.appointments.changes.pipe(
      filter((change) => change.tenantId === user.tenantId), // only your own clinic
      map(({ type, appointment, byPatient }) => ({
        data: { type, appointment, byPatient },
      })),
    );
    // Fires once when the change stream ends (the server is shutting down).
    const ended = changes.pipe(ignoreElements(), endWith(true));
    // A comment line every 20s keeps proxies from closing a quiet connection. It must stop when the
    // changes end: merge() only completes when every source does, and an open stream blocks shutdown.
    const keepAlive = interval(20_000).pipe(
      map(() => ({ comment: 'ping' })),
      takeUntil(ended),
    );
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

  /** Reschedule (drag and drop in the week view). Any logged-in member of the clinic may do it. */
  @Patch(':id')
  move(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: moveSchema }) body: MoveInput,
  ) {
    return this.appointments.move(user.tenantId, id, body);
  }
}
