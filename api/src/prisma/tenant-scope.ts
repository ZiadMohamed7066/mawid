import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma } from '@prisma/client';

// Clinic isolation in one place. Every query on a clinic's data is limited to the clinic of the
// current request, whatever the calling code passes. A query with no clinic set throws instead of
// running unfiltered, and the few places that work across clinics say so explicitly.

/** Models that belong to one clinic (they all have a tenantId column). */
const SCOPED_MODELS = new Set([
  'User',
  'Service',
  'WorkingHours',
  'TimeOff',
  'Patient',
  'Appointment',
]);
const FILTERED = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
  'upsert',
]);
const CREATES = new Set(['create', 'createMany', 'createManyAndReturn']);

type Scope = { tenantId?: string; allTenants?: boolean };
const storage = new AsyncLocalStorage<Scope>();

/** A query that would read or write outside the current clinic. Always a bug: it fails the request (500). */
export class TenantScopeError extends Error {
  override name = 'TenantScopeError';
}

/** Gives one HTTP request its own scope (registered for every request in app.setup.ts). */
export function requestScope(next: () => void) {
  storage.run({}, next);
}

/** Sets the clinic for the rest of the current request. It can't be changed to another clinic. */
export function enterTenant(tenantId: string) {
  const scope = storage.getStore();
  if (!scope || scope.allTenants)
    throw new TenantScopeError('enterTenant() outside a request scope');
  if (scope.tenantId && scope.tenantId !== tenantId)
    throw new TenantScopeError(
      'This request already belongs to another clinic',
    );
  scope.tenantId = tenantId;
}

// Both await `fn` inside the scope: a Prisma query is lazy and only runs when awaited, so awaiting it
// after run() returned would run it outside the scope.

/** Runs `fn` as one clinic, e.g. work done for a clinic outside a request. */
export function asTenant<T>(tenantId: string, fn: () => T | PromiseLike<T>) {
  return storage.run({ tenantId }, async () => await fn());
}

/**
 * Runs `fn` across all clinics: sign-in by email, the reminder worker, tests that inspect the database.
 * Each use is a deliberate exception, so keep them few (search the code for acrossTenants).
 */
export function acrossTenants<T>(fn: () => T | PromiseLike<T>) {
  return storage.run({ allTenants: true }, async () => await fn());
}

type Args = {
  where?: Record<string, unknown>;
  data?: unknown;
  create?: unknown;
};

/** The query arguments limited to the current clinic (exported for unit tests). */
export function scopeArgs(
  model: string | undefined,
  operation: string,
  args: Args,
  scope: Scope | undefined = storage.getStore(),
): Args {
  if (!model || !SCOPED_MODELS.has(model) || scope?.allTenants) return args;
  const tenantId = scope?.tenantId;
  const what = `${model}.${operation}`;
  if (!tenantId) throw new TenantScopeError(`${what} ran without a clinic`);

  // A value the code passed for another clinic is a bug: refuse it rather than quietly replace it.
  const mustMatch = (value: unknown) => {
    if (value !== undefined && value !== tenantId)
      throw new TenantScopeError(`${what} asked for another clinic`);
  };
  const stamp = (data: unknown) => {
    const row = (data ?? {}) as Record<string, unknown>;
    if ('tenant' in row) {
      // A relation write (tenant: { connect: { id } }): Prisma refuses tenantId next to it.
      const connect = (row.tenant as { connect?: { id?: unknown } }).connect;
      if (connect?.id !== tenantId)
        throw new TenantScopeError(`${what} asked for another clinic`);
      return row;
    }
    mustMatch(row.tenantId);
    return { ...row, tenantId };
  };

  const scoped: Args = { ...args };
  if (FILTERED.has(operation)) {
    const where = { ...args.where };
    mustMatch(where.tenantId);
    // Compound unique keys that include the clinic, e.g. { tenantId_phone: { tenantId, phone } }.
    for (const [key, value] of Object.entries(where))
      if (key.startsWith('tenantId_'))
        mustMatch((value as { tenantId?: unknown }).tenantId);
    scoped.where = { ...where, tenantId };
  }
  if (CREATES.has(operation))
    scoped.data = Array.isArray(args.data)
      ? args.data.map(stamp)
      : stamp(args.data);
  if (operation === 'upsert') scoped.create = stamp(args.create);
  return scoped;
}

/** The Prisma Client extension that applies scopeArgs to every model query. */
export const tenantIsolation = Prisma.defineExtension({
  name: 'tenant-isolation',
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        return query(
          scopeArgs(model, operation, args as Args) as typeof args,
        );
      },
    },
  },
});
