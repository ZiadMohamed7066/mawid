import { Prisma } from '@prisma/client';
import { canChangeStatus } from './appointments.schemas.js';
import { isOverlapError } from './appointments.service.js';

describe('status changes', () => {
  it('lets a visit move forward and fix a mis-click', () => {
    expect(canChangeStatus('BOOKED', 'CONFIRMED')).toBe(true);
    expect(canChangeStatus('CONFIRMED', 'DONE')).toBe(true);
    expect(canChangeStatus('DONE', 'NO_SHOW')).toBe(true);
    expect(canChangeStatus('NO_SHOW', 'CONFIRMED')).toBe(true);
    expect(canChangeStatus('CANCELLED', 'BOOKED')).toBe(true);
  });

  it('refuses jumps that make no sense', () => {
    expect(canChangeStatus('CANCELLED', 'DONE')).toBe(false);
    expect(canChangeStatus('CANCELLED', 'CONFIRMED')).toBe(false);
    expect(canChangeStatus('DONE', 'CANCELLED')).toBe(false);
    expect(canChangeStatus('NO_SHOW', 'BOOKED')).toBe(false);
  });

  it('allows setting the same status again', () => {
    expect(canChangeStatus('DONE', 'DONE')).toBe(true);
  });
});

describe('isOverlapError', () => {
  it('matches the Postgres code 23P01, not the wording', () => {
    const unknown = new Prisma.PrismaClientUnknownRequestError(
      'db error: code: "23P01", some other text',
      { clientVersion: 'test' },
    );
    expect(isOverlapError(unknown)).toBe(true);
    const known = new Prisma.PrismaClientKnownRequestError('raw query failed', {
      code: 'P2010',
      clientVersion: 'test',
      meta: { code: '23P01' },
    });
    expect(isOverlapError(known)).toBe(true);
  });

  it('ignores other errors', () => {
    const unique = new Prisma.PrismaClientKnownRequestError('unique', {
      code: 'P2002',
      clientVersion: 'test',
      meta: { target: ['slug'] },
    });
    expect(isOverlapError(unique)).toBe(false);
    expect(isOverlapError(new Error('23P01'))).toBe(false);
  });
});
