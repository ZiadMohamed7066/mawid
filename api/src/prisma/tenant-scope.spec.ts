import { scopeArgs, TenantScopeError } from './tenant-scope.js';

const A = { tenantId: 'clinic-a' };

describe('scopeArgs (clinic isolation)', () => {
  it('adds the clinic to every read, update and delete', () => {
    for (const op of [
      'findUnique',
      'findMany',
      'count',
      'update',
      'updateMany',
      'delete',
      'deleteMany',
    ])
      expect(
        scopeArgs('Appointment', op, { where: { id: 'x' } }, A).where,
      ).toEqual({
        id: 'x',
        tenantId: 'clinic-a',
      });
  });

  it('filters a query that had no where at all', () => {
    expect(scopeArgs('Patient', 'findMany', {}, A).where).toEqual({
      tenantId: 'clinic-a',
    });
  });

  it('stamps the clinic on created rows, one or many', () => {
    expect(
      scopeArgs('Service', 'create', { data: { nameEn: 'Checkup' } }, A).data,
    ).toEqual({
      nameEn: 'Checkup',
      tenantId: 'clinic-a',
    });
    expect(
      scopeArgs(
        'WorkingHours',
        'createMany',
        { data: [{ weekday: 1 }, { weekday: 2 }] },
        A,
      ).data,
    ).toEqual([
      { weekday: 1, tenantId: 'clinic-a' },
      { weekday: 2, tenantId: 'clinic-a' },
    ]);
  });

  it('scopes both sides of an upsert', () => {
    const args = scopeArgs(
      'Patient',
      'upsert',
      {
        where: { tenantId_phone: { tenantId: 'clinic-a', phone: '+201' } },
        create: { phone: '+201' },
      },
      A,
    );
    expect(args.where).toMatchObject({ tenantId: 'clinic-a' });
    expect(args.create).toEqual({ phone: '+201', tenantId: 'clinic-a' });
  });

  it('refuses a query that names another clinic, instead of quietly rewriting it', () => {
    expect(() =>
      scopeArgs(
        'Appointment',
        'findMany',
        { where: { tenantId: 'clinic-b' } },
        A,
      ),
    ).toThrow(TenantScopeError);
    expect(() =>
      scopeArgs(
        'Patient',
        'upsert',
        { where: { tenantId_phone: { tenantId: 'clinic-b', phone: '1' } } },
        A,
      ),
    ).toThrow(TenantScopeError);
    expect(() =>
      scopeArgs('Service', 'create', { data: { tenantId: 'clinic-b' } }, A),
    ).toThrow(TenantScopeError);
    expect(() =>
      scopeArgs(
        'User',
        'create',
        { data: { tenant: { connect: { id: 'clinic-b' } } } },
        A,
      ),
    ).toThrow(TenantScopeError);
  });

  it('refuses any clinic query when no clinic is set, rather than running unfiltered', () => {
    expect(() => scopeArgs('Appointment', 'findMany', {}, {})).toThrow(
      'ran without a clinic',
    );
    expect(() =>
      scopeArgs('User', 'findUnique', { where: { id: 'u' } }, undefined),
    ).toThrow(TenantScopeError);
  });

  it('leaves cross-clinic work, the Tenant table and raw SQL alone', () => {
    const args = { where: { id: 'x' } };
    expect(
      scopeArgs('Appointment', 'findMany', args, { allTenants: true }),
    ).toBe(args);
    expect(scopeArgs('Tenant', 'findUnique', args, undefined)).toBe(args);
    expect(scopeArgs(undefined, '$queryRaw', args, undefined)).toBe(args);
  });
});
