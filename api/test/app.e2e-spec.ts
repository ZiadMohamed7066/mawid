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
import { acrossTenants } from '../src/prisma/tenant-scope.js';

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
    // Straight to the database, past the app and its clinic scope: a deliberate cross-clinic call.
    const error = await acrossTenants(async () => {
      const existing = await prisma.appointment.findFirstOrThrow({
        where: { staffId: me.id },
      });
      const { id: _id, createdAt: _createdAt, ...copy } = existing;
      return prisma.appointment.create({ data: copy });
    }).catch((e: unknown) => e);
    expect(isOverlapError(error)).toBe(true);
  });

  it('still books when the queue hangs, and the hourly reconcile puts the reminder back', async () => {
    const owner = await signupClinic('clinic-rq');
    const slug = `clinic-rq-${run}`;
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
      .plus({ days: 5 })
      .toISODate()!;
    const { body: slots } = await request(server)
      .get(`/public/${slug}/slots`)
      .query({ serviceId: service.id, staffId: me.id, date })
      .expect(200);

    // Redis unreachable: every queue call hangs. The booking is still saved and answered.
    const reminders = app.get(AppointmentsService)['reminders'];
    const hang = () => new Promise<never>(() => {});
    const add = vi.spyOn(reminders, 'add').mockImplementation(hang);
    const remove = vi.spyOn(reminders, 'remove').mockImplementation(hang);
    const started = Date.now();
    const { body: visit } = await request(server)
      .post(`/public/${slug}/book`)
      .send({
        serviceId: service.id,
        staffId: me.id,
        startsAt: slots[0],
        patient: { name: 'Patient', phone: '+201000000301' },
      })
      .expect(201);
    expect(Date.now() - started).toBeLessThan(8_000); // gave up on the queue, didn't wait forever
    add.mockRestore();
    remove.mockRestore();
    expect(await reminders.getJob(visit.id)).toBeFalsy(); // the reminder is missing...

    // The worker runs it across all clinics (ReminderProcessor); here it is called directly.
    await acrossTenants(() =>
      app.get(AppointmentsService).reconcileReminders(),
    );
    const job = await reminders.getJob(visit.id); // ...until the reconcile job runs
    expect(job?.name).toBe('send');

    // Moving it twice keeps exactly one reminder, at the new time minus 24h.
    for (const time of ['11:00', '12:00'])
      await owner
        .patch(`/appointments/${visit.id}`)
        .send({ date, time })
        .expect(200);
    const moved = await reminders.getJob(visit.id);
    const startsAt = DateTime.fromISO(`${date}T12:00`, {
      zone: 'Africa/Cairo',
    });
    expect(moved!.timestamp + moved!.delay).toBeCloseTo(
      startsAt.minus({ days: 1 }).toMillis(),
      -4, // within ~10 s
    );
    const delayed = await reminders.getDelayed();
    expect(delayed.filter((j) => j.id === visit.id)).toHaveLength(1);
  }, 20_000);

  it("never lets one clinic read or change another clinic's data", async () => {
    // Clinic A with a service, working hours, time off and a booked visit.
    const a = await signupClinic('clinic-iso-a');
    const slugA = `clinic-iso-a-${run}`;
    const { body: meA } = await a.get('/auth/me').expect(200);
    const { body: service } = await a
      .post('/services')
      .send(checkup)
      .expect(201);
    const everyDay = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      startTime: '09:00',
      endTime: '17:00',
    }));
    await a.put(`/staff/${meA.id}/working-hours`).send(everyDay).expect(200);
    const date = DateTime.now()
      .setZone('Africa/Cairo')
      .plus({ days: 4 })
      .toISODate()!;
    const { body: off } = await a
      .post(`/staff/${meA.id}/time-off`)
      .send({ from: `${date}T15:00`, to: `${date}T16:00` })
      .expect(201);
    const { body: slots } = await request(server)
      .get(`/public/${slugA}/slots`)
      .query({ serviceId: service.id, staffId: meA.id, date })
      .expect(200);
    const { body: visit } = await request(server)
      .post(`/public/${slugA}/book`)
      .send({
        serviceId: service.id,
        staffId: meA.id,
        startsAt: slots[0],
        patient: { name: 'Private Patient', phone: '+201000000201' },
      })
      .expect(201);

    // Clinic B, signed in, uses A's ids everywhere: every write is a 404, every list stays empty of A.
    const b = await signupClinic('clinic-iso-b');
    const slugB = `clinic-iso-b-${run}`;
    const { body: meB } = await b.get('/auth/me').expect(200);
    await b.patch(`/services/${service.id}`).send({ price: 1 }).expect(404);
    await b.delete(`/services/${service.id}`).expect(404);
    await b.put(`/staff/${meA.id}/working-hours`).send(everyDay).expect(404);
    await b
      .post(`/staff/${meA.id}/time-off`)
      .send({ from: `${date}T10:00`, to: `${date}T11:00` })
      .expect(404);
    await b.delete(`/staff/${meA.id}/time-off/${off.id}`).expect(404);
    await b.delete(`/staff/${meB.id}/time-off/${off.id}`).expect(404);
    await b
      .patch(`/appointments/${visit.id}/status`)
      .send({ status: 'CANCELLED' })
      .expect(404);
    await b
      .patch(`/appointments/${visit.id}`)
      .send({ date, time: '12:00' })
      .expect(404);

    const lists = await Promise.all([
      b.get('/services').expect(200),
      b.get('/staff').expect(200),
      b.get('/appointments').query({ date, days: 7 }).expect(200),
    ]);
    for (const { text } of lists) {
      expect(text).not.toContain(service.id);
      expect(text).not.toContain(meA.id);
      expect(text).not.toContain(visit.id);
      expect(text).not.toContain('Private Patient');
    }

    // B's public page can't be used to see or book A's service or doctor.
    await request(server)
      .get(`/public/${slugB}/slots`)
      .query({ serviceId: service.id, staffId: meA.id, date })
      .expect(404);
    await request(server)
      .post(`/public/${slugB}/book`)
      .send({
        serviceId: service.id,
        staffId: meA.id,
        startsAt: slots[1],
        patient: { name: 'Sneaky', phone: '+201000000202' },
      })
      .expect(404);

    // A's data is untouched.
    const { body: dayA } = await a
      .get('/appointments')
      .query({ date })
      .expect(200);
    expect(dayA).toMatchObject([{ id: visit.id, status: 'BOOKED' }]);
  });

  it('follows the status rules and restores a cancelled visit only into a free time', async () => {
    const owner = await signupClinic('clinic-st');
    const slug = `clinic-st-${run}`;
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
      .plus({ days: 3 })
      .toISODate()!;
    const { body: slots } = await request(server)
      .get(`/public/${slug}/slots`)
      .query({ serviceId: service.id, staffId: me.id, date })
      .expect(200);
    const book = (startsAt: string, phone: string) =>
      request(server)
        .post(`/public/${slug}/book`)
        .send({
          serviceId: service.id,
          staffId: me.id,
          startsAt,
          patient: { name: 'Patient', phone },
        })
        .expect(201)
        .then((res) => res.body as { id: string });
    const setStatus = (id: string, status: string) =>
      owner.patch(`/appointments/${id}/status`).send({ status });

    const first = await book(slots[0], '+201000000101');
    await setStatus(first.id, 'CANCELLED').expect(200);
    await setStatus(first.id, 'DONE').expect(409); // a cancelled visit can't be "done"

    // Its time is free again, so restoring works and brings back the reminder.
    await setStatus(first.id, 'BOOKED').expect(200);
    const reminders = app.get(AppointmentsService)['reminders'];
    expect(await reminders.getJob(first.id)).toBeTruthy();

    // Cancelled again, someone else takes the time: restoring is refused with 409, not a crash.
    await setStatus(first.id, 'CANCELLED').expect(200);
    await book(slots[0], '+201000000102');
    await setStatus(first.id, 'BOOKED').expect(409);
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

  it('keeps breaks and time off free of bookings and moves', async () => {
    const owner = await signupClinic('clinic-t');
    const slug = `clinic-t-${run}`;
    const { body: me } = await owner.get('/auth/me').expect(200);
    const { body: service } = await owner
      .post('/services')
      .send(checkup)
      .expect(201);
    // A daily break is two working blocks: 09-13 and 14-17.
    const withBreak = [0, 1, 2, 3, 4, 5, 6].flatMap((weekday) => [
      { weekday, startTime: '09:00', endTime: '13:00' },
      { weekday, startTime: '14:00', endTime: '17:00' },
    ]);
    await owner
      .put(`/staff/${me.id}/working-hours`)
      .send(withBreak)
      .expect(200);
    const date = DateTime.now()
      .setZone('Africa/Cairo')
      .plus({ days: 1 })
      .toISODate()!;
    const next = DateTime.fromISO(date).plus({ days: 1 }).toISODate()!;
    const at = (time: string) =>
      DateTime.fromISO(`${date}T${time}`, { zone: 'Africa/Cairo' })
        .toUTC()
        .toISO();
    const slots = async () =>
      (
        await request(server)
          .get(`/public/${slug}/slots`)
          .query({ serviceId: service.id, staffId: me.id, date })
          .expect(200)
      ).body as string[];
    const book = (time: string, phone: string) =>
      request(server)
        .post(`/public/${slug}/book`)
        .send({
          serviceId: service.id,
          staffId: me.id,
          startsAt: at(time),
          patient: { name: 'Patient', phone },
        });

    let free = await slots();
    expect(free).toContain(at('12:30'));
    expect(free).not.toContain(at('13:00')); // the break
    expect(free).not.toContain(at('13:30'));
    expect(free).toContain(at('14:00'));

    const { body: visit } = await book('10:00', '+201000000031').expect(201);

    // Time off 09:00-11:00 tomorrow: the 10:00 visit is reported, not deleted.
    const { body: added } = await owner
      .post(`/staff/${me.id}/time-off`)
      .send({
        from: `${date}T09:00`,
        to: `${date}T11:00`,
        reason: 'Conference',
      })
      .expect(201);
    expect(added.clashes.map((c: { id: string }) => c.id)).toEqual([visit.id]);
    expect(added.member.timeOff).toHaveLength(1);
    const off = added.member.timeOff[0];
    expect(off.startsAt).toBe(at('09:00'));
    expect(off.reason).toBe('Conference');

    free = await slots();
    expect(free).not.toContain(at('09:00'));
    expect(free).not.toContain(at('10:30'));
    expect(free).toContain(at('11:00'));
    await book('09:30', '+201000000032').expect(409);

    // The dashboard can't move a visit into time off, but can move it out.
    const move = (time: string) =>
      owner.patch(`/appointments/${visit.id}`).send({ date, time });
    await move('09:00').expect(409);
    await move('12:00').expect(200);
    await move('13:00').expect(409); // the break is outside working hours

    // Rules: owners/admins only, from before to, only this clinic's staff.
    const nurseEmail = `nurse-t-${run}@test.local`;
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
    await nurse
      .post(`/staff/${me.id}/time-off`)
      .send({ from: `${date}T15:00`, to: `${date}T16:00` })
      .expect(403);
    await owner
      .post(`/staff/${me.id}/time-off`)
      .send({ from: `${date}T16:00`, to: `${date}T15:00` })
      .expect(400);
    await (
      await signupClinic('clinic-u')
    )
      .post(`/staff/${me.id}/time-off`)
      .send({ from: `${date}T15:00`, to: `${date}T16:00` })
      .expect(404);

    // Removing it frees the times again; removing twice is 404.
    await owner.delete(`/staff/${me.id}/time-off/${off.id}`).expect(200);
    await owner.delete(`/staff/${me.id}/time-off/${off.id}`).expect(404);
    expect(await slots()).toContain(at('09:00'));

    // A whole day off (00:00 to 00:00 the next day) leaves no free time at all.
    await owner
      .post(`/staff/${me.id}/time-off`)
      .send({ from: `${date}T00:00`, to: `${next}T00:00` })
      .expect(201);
    expect(await slots()).toEqual([]);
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

  it('has no demo login unless DEMO_MODE is on', async () => {
    await request(server).get('/demo/clinics').expect(404);
    await request(server)
      .post('/demo/login')
      .send({ clinic: 'riyadh' })
      .expect(404);
  });
});
