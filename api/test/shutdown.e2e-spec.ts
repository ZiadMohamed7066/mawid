import '../src/env.js';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';

// A deploy stops the API with SIGTERM and kills it if it hasn't exited 30s later.
// An open dashboard (a live stream) must not keep it running until that kill.
describe('Shutdown (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0);
  });

  it('closes open live streams and stops within a few seconds', async () => {
    const run = Date.now().toString(36);
    const signup = await request(app.getHttpServer())
      .post('/auth/signup')
      .send({
        clinicName: 'Shutdown clinic',
        slug: `shutdown-${run}`,
        timezone: 'Africa/Cairo',
        name: 'Dr Stop',
        email: `stop-${run}@test.local`,
        password: 'password123',
      })
      .expect(201);
    const cookie = (
      signup.headers['set-cookie'] as unknown as string[]
    )[0].split(';')[0];

    const res = await fetch(`${await app.getUrl()}/appointments/events`, {
      headers: { cookie },
    });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    // Read until the server ends the stream.
    const streamEnded = (async () => {
      while (!(await reader.read()).done);
      return true;
    })();

    const started = Date.now();
    await app.close(); // what SIGTERM runs (2s of the health check answering 503 included)
    const tookMs = Date.now() - started;

    expect(await streamEnded).toBe(true);
    expect(tookMs).toBeLessThan(5_000);
  }, 15_000);
});
