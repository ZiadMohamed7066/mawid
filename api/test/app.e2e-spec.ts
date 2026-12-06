import '../src/env.js';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DateTime } from 'luxon';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import {
  AppointmentsService,
  isOverlapError,
  type AppointmentChange,
} from '../src/appointments/appointments.service.js';
import { manageToken } from '../src/appointments/manage-token.js';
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

  it('makes the booking link from the clinic name when none is given', async () => {
    const slugOf = async (clinicName: string, email: string) => {
      const agent = request.agent(server);
      await agent
        .post('/auth/signup')
        .send({
          clinicName,
          timezone: 'Africa/Cairo',
          name: 'Dr Auto',
          email: `${email}-${run}@test.local`,
          password: 'password123',
        })
        .expect(201);
      const { body: me } = await agent.get('/auth/me').expect(200);
      return me.tenant.slug as string;
    };

    expect(await slugOf(`Smile Clinic ${run}!`, 'auto-1')).toBe(
      `smile-clinic-${run}`,
    );
    // Same name again: the link gets 4 random characters, so both clinics have their own.
    expect(await slugOf(`Smile Clinic ${run}!`, 'auto-2')).toMatch(
      new RegExp(`^smile-clinic-${run}-[0-9a-f]{4}$`),
    );
    // An Arabic-only name has no English letters to use.
    expect(await slugOf('عيادة الابتسامة', 'auto-3')).toMatch(
      /^clinic-[0-9a-f]{4}$/,
    );
  });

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
      .sort((x, y) => x - y);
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

  it('moves an appointment only to a free time inside working hours', async () => {
    const owner = await signupClinic('clinic-m');
    const slug = `clinic-m-${run}`;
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
    const book = async (time: string, phone: string) =>
      (
        await request(server)
          .post(`/public/${slug}/book`)
          .send({
            serviceId: service.id,
            staffId: me.id,
            startsAt: DateTime.fromISO(`${date}T${time}`, {
              zone: 'Africa/Cairo',
            })
              .toUTC()
              .toISO(),
            patient: { name: 'Patient', phone },
          })
          .expect(201)
      ).body as { id: string };
    const first = await book('09:00', '+201000000011');
    await book('09:30', '+201000000012');
    const move = (time: string, day = date, agent = owner) =>
      agent.patch(`/appointments/${first.id}`).send({ date: day, time });

    // A free time inside the hours: it moves and keeps its 30 minutes.
    const { body: moved } = await move('10:15').expect(200);
    const tenFifteen = DateTime.fromISO(`${date}T10:15`, {
      zone: 'Africa/Cairo',
    });
    expect(new Date(moved.startsAt).getTime()).toBe(tenFifteen.toMillis());
    expect(new Date(moved.endsAt).getTime()).toBe(
      tenFifteen.plus({ minutes: 30 }).toMillis(),
    );

    await move('09:45').expect(409); // overlaps the 09:30 visit
    await move('16:45').expect(409); // would end at 17:15, after working hours
    const twoDaysAgo = DateTime.fromISO(date).minus({ days: 2 }).toISODate()!;
    await move('10:00', twoDaysAgo).expect(409); // in the past
    await move('10:15', date, await signupClinic('clinic-n')).expect(404); // another clinic

    // Staff members may reschedule too.
    const nurseEmail = `nurse-m-${run}@test.local`;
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
    await move('11:00', date, nurse).expect(200);

    // The week view lists both visits.
    const { body: week } = await owner
      .get('/appointments')
      .query({
        date: DateTime.fromISO(date).minus({ days: 1 }).toISODate(),
        days: 7,
      })
      .expect(200);
    expect(week).toHaveLength(2);
  });

  it('lets the patient cancel or reschedule from the email link', async () => {
    const owner = await signupClinic('clinic-p2');
    const slug = `clinic-p2-${run}`;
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
      .plus({ days: 2 })
      .toISODate()!;
    const slotsNow = async () =>
      (
        await request(server)
          .get(`/public/${slug}/slots`)
          .query({ serviceId: service.id, staffId: me.id, date })
          .expect(200)
      ).body as string[];
    const slots = await slotsNow();
    const book = async (startsAt: string, phone: string) =>
      (
        await request(server)
          .post(`/public/${slug}/book`)
          .send({
            serviceId: service.id,
            staffId: me.id,
            startsAt,
            patient: { name: 'Patient', phone, email: `${phone}@test.local` },
          })
          .expect(201)
      ).body as { id: string };
    const mine = await book(slots[0], '+201000000021');
    await book(slots[1], '+201000000022'); // someone else's visit
    const link = `/manage/${mine.id}/${manageToken(mine.id)}`;
    const events: AppointmentChange[] = [];
    const sub = app
      .get(AppointmentsService)
      .changes.subscribe((e) => events.push(e));

    // The link opens the visit; a wrong or another visit's token looks like "not found".
    const { body: view } = await request(server).get(link).expect(200);
    expect(view.tenant.slug).toBe(slug);
    expect(view.service.id).toBe(service.id);
    await request(server).get(`/manage/${mine.id}/wrong-token`).expect(404);
    await request(server)
      .get(`/manage/${mine.id}/${manageToken('another-id')}`)
      .expect(404);

    // Reschedule: only to a free slot.
    await request(server)
      .post(`${link}/reschedule`)
      .send({ startsAt: slots[1] }) // taken by the other patient
      .expect(409);
    const offGrid = new Date(Date.parse(slots[3]) + 5 * 60_000).toISOString();
    await request(server)
      .post(`${link}/reschedule`)
      .send({ startsAt: offGrid })
      .expect(409);
    const { body: moved } = await request(server)
      .post(`${link}/reschedule`)
      .send({ startsAt: slots[3] })
      .expect(201);
    expect(moved.startsAt).toBe(slots[3]);
    expect(await slotsNow()).toContain(slots[0]); // the old time is free again
    expect(events.at(-1)).toMatchObject({ byPatient: true, type: 'updated' });

    // Cancel: once. Afterwards nothing can be changed.
    const { body: cancelled } = await request(server)
      .post(`${link}/cancel`)
      .expect(201);
    expect(cancelled.status).toBe('CANCELLED');
    expect(events.at(-1)?.appointment.status).toBe('CANCELLED');
    expect(events.at(-1)?.byPatient).toBe(true);
    await request(server).post(`${link}/cancel`).expect(409);
    await request(server)
      .post(`${link}/reschedule`)
      .send({ startsAt: slots[4] })
      .expect(409);
    sub.unsubscribe();
  });

  it('pushes live calendar updates to the same clinic only', async () => {
    await app.listen(0); // a real port: the stream needs a real HTTP connection
    const url = await app.getUrl();

    // Sign up a clinic and return its login cookie, so fetch() can use it.
    const cookieFor = async (name: string) => {
      const res = await request(server)
        .post('/auth/signup')
        .send({
          clinicName: name,
          slug: `${name}-${run}`,
          timezone: 'Africa/Cairo',
          name: 'Dr Live',
          email: `${name}-${run}@test.local`,
          password: 'password123',
        })
        .expect(201);
      return (res.headers['set-cookie'] as unknown as string[])[0].split(
        ';',
      )[0];
    };
    const cookieA = await cookieFor('live-a');
    const cookieB = await cookieFor('live-b');

    // Open the live stream for both clinics, like two dashboards would.
    const open = async (cookie: string) => {
      const res = await fetch(`${url}/appointments/events`, {
        headers: { cookie },
      });
      expect(res.headers.get('content-type')).toContain('text/event-stream');
      return res.body!.getReader();
    };
    const streamA = await open(cookieA);
    const streamB = await open(cookieB);
    // Everything a stream sends during the next `ms` milliseconds
    // (Nest sends a lone "\n" when the stream opens, so one read is not enough).
    // A read still waiting at the deadline is kept for the next call, so no event is lost.
    const waiting = new Map<typeof streamA, ReturnType<typeof streamA.read>>();
    const collect = async (reader: typeof streamA, ms: number) => {
      const decoder = new TextDecoder();
      const deadline = Date.now() + ms;
      let text = '';
      while (Date.now() < deadline) {
        const timeout = new Promise<null>((resolve) =>
          setTimeout(() => resolve(null), deadline - Date.now()),
        );
        if (!waiting.has(reader)) waiting.set(reader, reader.read());
        const chunk = await Promise.race([waiting.get(reader)!, timeout]);
        if (!chunk) break; // deadline: the read stays in `waiting`
        waiting.delete(reader);
        if (chunk.done) break;
        text += decoder.decode(chunk.value);
      }
      return text;
    };

    // A patient books at clinic A.
    const { body: me } = await request(server)
      .get('/auth/me')
      .set('Cookie', cookieA)
      .expect(200);
    const { body: service } = await request(server)
      .post('/services')
      .set('Cookie', cookieA)
      .send(checkup)
      .expect(201);
    const everyDay = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      startTime: '09:00',
      endTime: '17:00',
    }));
    await request(server)
      .put(`/staff/${me.id}/working-hours`)
      .set('Cookie', cookieA)
      .send(everyDay)
      .expect(200);
    const date = DateTime.now()
      .setZone('Africa/Cairo')
      .plus({ days: 1 })
      .toISODate()!;
    const { body: slots } = await request(server)
      .get(`/public/live-a-${run}/slots`)
      .query({ serviceId: service.id, staffId: me.id, date })
      .expect(200);
    const { body: booked } = await request(server)
      .post(`/public/live-a-${run}/book`)
      .send({
        serviceId: service.id,
        staffId: me.id,
        startsAt: slots[0],
        patient: { name: 'Live', phone: '+201000000099' },
      })
      .expect(201);

    // Clinic A gets the new appointment itself, ready to draw as a row.
    const eventA = await collect(streamA, 1000);
    expect(eventA).toContain('"type":"booked"');
    expect(eventA).toContain(`"id":"${booked.id}"`);
    expect(eventA).toContain('"name":"Live"');
    expect(await collect(streamB, 500)).not.toContain('appointment'); // clinic B hears nothing

    // A status change sends the updated row.
    await request(server)
      .patch(`/appointments/${booked.id}/status`)
      .set('Cookie', cookieA)
      .send({ status: 'CONFIRMED' })
      .expect(200);
    const updateA = await collect(streamA, 1000);
    expect(updateA).toContain('"type":"updated"');
    expect(updateA).toContain('"status":"CONFIRMED"');
    expect(updateA).not.toContain('"byPatient":true'); // the clinic did this one

    // The patient cancels from their email link: the event says so, for the dashboard's toast.
    await request(server)
      .post(`/manage/${booked.id}/${manageToken(booked.id)}/cancel`)
      .expect(201);
    const cancelA = await collect(streamA, 1000);
    expect(cancelA).toContain('"status":"CANCELLED"');
    expect(cancelA).toContain('"byPatient":true');

    await streamA.cancel();
    await streamB.cancel();
  });

  it('refuses the live stream without login (401)', () =>
    request(server).get('/appointments/events').expect(401));
});
