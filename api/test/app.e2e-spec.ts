import '../src/env.js';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DateTime } from 'luxon';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { isOverlapError } from '../src/appointments/appointments.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

// Runs against the real Postgres + Redis from docker-compose (start them first: docker compose up -d).
// Every run uses new emails and slugs, so it can run again and again on the same database.
const run = Date.now().toString(36);
const checkup = {
  nameAr: 'كشف',
  nameEn: 'Checkup',
  durationMin: 30,
  price: 300,
};

describe('Mawid API (e2e)', () => {
  let app: INestApplication;
  let server: Parameters<typeof request>[0];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    server = app.getHttpServer();
  });

  afterAll(() => app.close());

  /** Signs up a new clinic and returns a client that keeps its login cookie. */
  async function signupClinic(name: string) {
    const agent = request.agent(server);
    await agent
      .post('/auth/signup')
      .send({
        clinicName: name,
        slug: `${name}-${run}`,
        timezone: 'Africa/Cairo',
        name: 'Dr Owner',
        email: `${name}-${run}@test.local`,
        password: 'password123',
      })
      .expect(201);
    return agent;
  }

  it('needs a login (401)', () => request(server).get('/services').expect(401));

  it('rejects an invalid body (400)', () =>
    request(server).post('/auth/signup').send({ email: 'nope' }).expect(400));

  it('rejects a wrong password (401)', async () => {
    await signupClinic('clinic-p');
    await request(server)
      .post('/auth/login')
      .send({ email: `clinic-p-${run}@test.local`, password: 'wrong-password' })
      .expect(401);
  });

  it('keeps clinics apart', async () => {
    const a = await signupClinic('clinic-a');
    const b = await signupClinic('clinic-b');
    const { body: service } = await a
      .post('/services')
      .send(checkup)
      .expect(201);

    expect((await b.get('/services').expect(200)).body).toEqual([]);
    await b.patch(`/services/${service.id}`).send({ price: 1 }).expect(404);
    await b.delete(`/services/${service.id}`).expect(404);
  });

  it('lets only owners and admins manage services (403 for staff)', async () => {
    const owner = await signupClinic('clinic-c');
    const nurseEmail = `nurse-${run}@test.local`;
    await owner
      .post('/staff')
      .send({
        name: 'Nurse',
        email: nurseEmail,
        password: 'password123',
        role: 'STAFF',
      })
      .expect(201);

    const nurse = request.agent(server);
    await nurse
      .post('/auth/login')
      .send({ email: nurseEmail, password: 'password123' })
      .expect(200);
    await nurse.get('/services').expect(200);
    await nurse.post('/services').send(checkup).expect(403);
  });

  it('books a free slot and never double-books', async () => {
    const owner = await signupClinic('clinic-d');
    const slug = `clinic-d-${run}`;
    const { body: me } = await owner.get('/auth/me').expect(200);
    const { body: service } = await owner
      .post('/services')
      .send(checkup)
      .expect(201);
    const everyDay = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      startTime: '09:00',
      endTime: '17:00',
    }));
    await owner.put(`/staff/${me.id}/working-hours`).send(everyDay).expect(200);

    const date = DateTime.now()
      .setZone('Africa/Cairo')
      .plus({ days: 1 })
      .toISODate()!;
    const { body: slots } = await request(server)
      .get(`/public/${slug}/slots`)
      .query({ serviceId: service.id, staffId: me.id, date })
      .expect(200);
    expect(slots).toHaveLength(16); // 09:00-17:00 in 30 minute slots

    const book = (startsAt: string, phone: string) =>
      request(server)
        .post(`/public/${slug}/book`)
        .send({
          serviceId: service.id,
          staffId: me.id,
          startsAt,
          patient: { name: 'Patient', phone },
        });

    // Booking a slot works once; the same slot again is refused.
    expect((await book(slots[0], '+201000000001')).status).toBe(201);
    expect((await book(slots[0], '+201000000002')).status).toBe(409);

    // Two patients clicking the same slot at the same moment: exactly one wins.
    const statuses = (
      await Promise.all([
        book(slots[1], '+201000000003'),
        book(slots[1], '+201000000004'),
      ])
    )
      .map((res) => res.status)
      .sort();
    expect(statuses).toEqual([201, 409]);

    // A time that is not a slot (inside the hour) is refused.
    expect(
      (
        await book(
          new Date(new Date(slots[2]).getTime() + 5 * 60_000).toISOString(),
          '+201000000005',
        )
      ).status,
    ).toBe(409);

    // The dashboard sees both bookings.
    const { body: day } = await owner
      .get('/appointments')
      .query({ date })
      .expect(200);
    expect(day).toHaveLength(2);

    // The database constraint itself rejects an overlap, even if the app's checks were skipped.
    const prisma = app.get(PrismaService);
    const existing = await prisma.appointment.findFirstOrThrow({
      where: { staffId: me.id },
    });
    const { id: _id, createdAt: _createdAt, ...copy } = existing;
    const error = await prisma.appointment
      .create({ data: copy })
      .catch((e: unknown) => e);
    expect(isOverlapError(error)).toBe(true);
  });
});
