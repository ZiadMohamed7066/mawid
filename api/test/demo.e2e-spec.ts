import '../src/env.js';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DateTime } from 'luxon';
import request from 'supertest';
import type { DemoProcessor as DemoProcessorType } from '../src/demo/demo.processor.js';

// Demo mode is read when the app module loads, so it is switched on before the import.
process.env.DEMO_MODE = 'true';
const { AppModule } = await import('../src/app.module.js');
const { configureApp } = await import('../src/app.setup.js');
const { DemoProcessor } = await import('../src/demo/demo.processor.js');

describe('Demo mode (e2e)', () => {
  let app: INestApplication;
  let server: Parameters<typeof request>[0];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init(); // creates the demo clinics if they are missing
    server = app.getHttpServer();
  }, 60_000);

  afterAll(() => app.close());

  it('lists the three demo clinics', async () => {
    const { body } = await request(server).get('/demo/clinics').expect(200);
    expect(body.map((c: { key: string }) => c.key)).toEqual([
      'riyadh',
      'dubai',
      'cairo',
    ]);
    expect(body[0]).toMatchObject({
      slug: 'demo-riyadh',
      timezone: 'Asia/Riyadh',
    });
  });

  it("signs in as a demo clinic's owner with one click", async () => {
    const agent = request.agent(server);
    await agent.post('/demo/login').send({ clinic: 'dubai' }).expect(200);
    const { body: me } = await agent.get('/auth/me').expect(200);
    expect(me.role).toBe('OWNER');
    expect(me.tenant).toMatchObject({
      slug: 'demo-dubai',
      timezone: 'Asia/Dubai',
    });
    // The clinic has a working week to look at.
    const monday = DateTime.now()
      .setZone('Asia/Dubai')
      .startOf('week')
      .toISODate();
    const { body: week } = await agent
      .get('/appointments')
      .query({ date: monday, days: 7 })
      .expect(200);
    expect(week.length).toBeGreaterThan(10);

    await request(server)
      .post('/demo/login')
      .send({ clinic: 'london' })
      .expect(400);
  });

  it('puts the demo clinics back, and leaves every other clinic alone', async () => {
    // A real clinic signs up while demo mode is on.
    const other = request.agent(server);
    const run = Date.now().toString(36);
    await other
      .post('/auth/signup')
      .send({
        clinicName: 'Not a demo',
        slug: `not-demo-${run}`,
        timezone: 'Asia/Riyadh',
        name: 'Dr Other',
        email: `other-${run}@test.local`,
        password: 'password123',
      })
      .expect(201);

    // A visitor adds a service to the Riyadh demo.
    const visitor = request.agent(server);
    await visitor.post('/demo/login').send({ clinic: 'riyadh' }).expect(200);
    const { body: before } = await visitor.get('/services').expect(200);
    await visitor
      .post('/services')
      .send({
        nameAr: 'تجربة',
        nameEn: 'Visitor test',
        durationMin: 15,
        price: 1,
      })
      .expect(201);
    expect((await visitor.get('/services').expect(200)).body).toHaveLength(
      before.length + 1,
    );

    // The nightly job runs.
    const counts = await app.get<DemoProcessorType>(DemoProcessor).process();
    expect(Object.keys(counts)).toEqual(['riyadh', 'dubai', 'cairo']);

    // The demo is whole again (a fresh login: the owner account was recreated).
    const again = request.agent(server);
    await again.post('/demo/login').send({ clinic: 'riyadh' }).expect(200);
    expect((await again.get('/services').expect(200)).body).toHaveLength(
      before.length,
    );
    // The other clinic is still there.
    await other.get('/auth/me').expect(200);
  }, 60_000);
});
