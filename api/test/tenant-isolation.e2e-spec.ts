import '../src/env.js';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DateTime } from 'luxon';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  acrossTenants,
  asTenant,
  TenantScopeError,
} from '../src/prisma/tenant-scope.js';

// The clinic filter is applied by the database client itself, so it holds even when a query forgets it.
// These queries name only an id, as a careless new endpoint would.
describe('Clinic isolation in the database client (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = Date.now().toString(36);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(() => app.close());

  /** A clinic open every day, with one booked visit; returns its id and the visit's id. */
  async function clinicWithVisit(name: string) {
    const agent = request.agent(app.getHttpServer());
    await agent
      .post('/auth/signup')
      .send({
        clinicName: name,
        slug: `${name}-${run}`,
        timezone: 'Africa/Cairo',
        name: 'Dr Iso',
        email: `${name}-${run}@test.local`,
        password: 'password123',
      })
      .expect(201);
    const { body: me } = await agent.get('/auth/me').expect(200);
    const { body: service } = await agent
      .post('/services')
      .send({ nameAr: 'كشف', nameEn: 'Checkup', durationMin: 30, price: 300 })
      .expect(201);
    await agent
      .put(`/staff/${me.id}/working-hours`)
      .send(
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          startTime: '09:00',
          endTime: '17:00',
        })),
      )
      .expect(200);
    const date = DateTime.now()
      .setZone('Africa/Cairo')
      .plus({ days: 3 })
      .toISODate();
    const { body: slots } = await agent
      .get(`/public/${name}-${run}/slots`)
      .query({ serviceId: service.id, staffId: me.id, date })
      .expect(200);
    const { body: visit } = await agent
      .post(`/public/${name}-${run}/book`)
      .send({
        serviceId: service.id,
        staffId: me.id,
        startsAt: slots[0],
        patient: { name: 'Layla', phone: '+201012345678' },
      })
      .expect(201);
    return { tenantId: me.tenant.id as string, visitId: visit.id as string };
  }

  it("never reads or writes another clinic's rows, even when a query forgets the filter", async () => {
    const a = await clinicWithVisit('iso-a');
    const b = await clinicWithVisit('iso-b');

    await asTenant(b.tenantId, async () => {
      // Read by id: not found, as if it didn't exist.
      expect(
        await prisma.appointment.findUnique({ where: { id: a.visitId } }),
      ).toBeNull();
      // A list with no filter at all: only clinic B's own visit.
      const all = await prisma.appointment.findMany();
      expect(all.map((v) => v.id)).toEqual([b.visitId]);
      // Update and delete by id: refused (record not found), nothing changes.
      await expect(
        prisma.appointment.update({
          where: { id: a.visitId },
          data: { status: 'CANCELLED' },
        }),
      ).rejects.toThrow();
      await expect(
        prisma.appointment.delete({ where: { id: a.visitId } }),
      ).rejects.toThrow();
      // Bulk changes with no filter only touch clinic B.
      const { count } = await prisma.patient.updateMany({
        data: { name: 'Changed' },
      });
      expect(count).toBe(1);
    });

    // Clinic A's visit and patient are untouched.
    const visitA = await asTenant(a.tenantId, () =>
      prisma.appointment.findUnique({
        where: { id: a.visitId },
        include: { patient: true },
      }),
    );
    expect(visitA?.status).toBe('BOOKED');
    expect(visitA?.patient.name).toBe('Layla');
  });

  it('refuses a clinic query that runs with no clinic set', async () => {
    await expect(prisma.appointment.findMany()).rejects.toThrow(
      TenantScopeError,
    );
    await expect(prisma.patient.count()).rejects.toThrow(TenantScopeError);
    // The deliberate exception still works, and says so in the code.
    expect(
      await acrossTenants(() => prisma.tenant.count()),
    ).toBeGreaterThan(0);
  });
});
