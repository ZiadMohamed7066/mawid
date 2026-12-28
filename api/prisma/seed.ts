// Demo data to try the app: one clinic with doctors, services, working hours (one with a lunch break, one with a day off),
// patients and 4 weeks of appointments (2 past, 2 ahead). Run with: npm run seed
// Safe to run again: it deletes the previous demo clinic first.
// Node runs this TypeScript file directly (built-in type stripping), no build step.
import '../src/env.ts';
import { PrismaClient } from '@prisma/client';
import { DateTime } from 'luxon';
import { hashPassword } from '../src/auth/password.ts';

const SLUG = 'demo';
const TIMEZONE = 'Africa/Cairo';
const PASSWORD = 'password123';

// The same "random" data on every run (a tiny seeded random number generator).
let seed = 42;
const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];

const prisma = new PrismaClient();

/** Deletes the old demo clinic and everything in it (children first, because of the foreign keys). */
async function reset() {
  const old = await prisma.tenant.findUnique({ where: { slug: SLUG } });
  if (!old) return;
  const where = { tenantId: old.id };
  await prisma.appointment.deleteMany({ where });
  await prisma.patient.deleteMany({ where });
  await prisma.workingHours.deleteMany({ where });
  await prisma.timeOff.deleteMany({ where });
  await prisma.service.deleteMany({ where });
  await prisma.user.deleteMany({ where });
  await prisma.tenant.delete({ where: { id: old.id } });
}

async function main() {
  await reset();
  const passwordHash = await hashPassword(PASSWORD);

  const tenant = await prisma.tenant.create({
    data: { name: 'Nile Dental Clinic', slug: SLUG, timezone: TIMEZONE },
  });
  const tenantId = tenant.id;

  // Weekdays: 0 = Sunday ... 6 = Saturday. Friday (5) is the weekend in Egypt.
  type Person = {
    name: string;
    email: string;
    role: 'OWNER' | 'ADMIN' | 'STAFF';
    days: number[];
    hours: [start: string, end: string][] | null; // working blocks per day; null = sees no patients, so not bookable
    dayOff?: number; // a whole day off this many days ahead (moved to the next working day)
  };
  const people: Person[] = [
    {
      name: 'Dr. Sara Adel',
      email: 'owner@mawid.demo',
      role: 'OWNER',
      days: [0, 1, 2, 3, 4],
      hours: [
        ['09:00', '13:00'],
        ['14:00', '17:00'],
      ], // a daily lunch break 13-14
    },
    {
      name: 'Mona Ibrahim',
      email: 'admin@mawid.demo',
      role: 'ADMIN',
      days: [],
      hours: null,
    }, // reception
    {
      name: 'Dr. Ahmed Fathy',
      email: 'ahmed@mawid.demo',
      role: 'STAFF',
      days: [6, 0, 1, 2, 3],
      hours: [['12:00', '20:00']],
    },
    {
      name: 'Dr. Nour Hassan',
      email: 'nour@mawid.demo',
      role: 'STAFF',
      days: [6, 1, 3, 4],
      hours: [['10:00', '18:00']],
      dayOff: 5, // a conference day next week
    },
  ];

  const doctors = [];
  for (const person of people) {
    const user = await prisma.user.create({
      data: {
        tenantId,
        name: person.name,
        email: person.email,
        role: person.role,
        passwordHash,
      },
    });
    if (!person.hours) continue;
    const blocks = person.hours;
    await prisma.workingHours.createMany({
      data: person.days.flatMap((weekday) =>
        blocks.map(([startTime, endTime]) => ({
          tenantId,
          staffId: user.id,
          weekday,
          startTime,
          endTime,
        })),
      ),
    });
    // The first working day at least `dayOff` days ahead becomes a whole day off (00:00 to 00:00).
    let offDay: string | undefined;
    if (person.dayOff) {
      let day = DateTime.now()
        .setZone(TIMEZONE)
        .startOf('day')
        .plus({ days: person.dayOff });
      while (!person.days.includes(day.weekday % 7))
        day = day.plus({ days: 1 });
      offDay = day.toISODate()!;
      await prisma.timeOff.create({
        data: {
          tenantId,
          staffId: user.id,
          startsAt: day.toJSDate(),
          endsAt: day.plus({ days: 1 }).toJSDate(),
          reason: 'Conference',
        },
      });
    }
    doctors.push({ id: user.id, days: person.days, blocks, offDay });
  }

  const services = await prisma.service.createManyAndReturn({
    data: [
      {
        tenantId,
        nameAr: 'كشف',
        nameEn: 'Checkup',
        durationMin: 30,
        price: 300,
      },
      {
        tenantId,
        nameAr: 'استشارة متابعة',
        nameEn: 'Follow-up',
        durationMin: 15,
        price: 150,
      },
      {
        tenantId,
        nameAr: 'تنظيف أسنان',
        nameEn: 'Teeth cleaning',
        durationMin: 45,
        price: 600,
      },
      {
        tenantId,
        nameAr: 'حشو',
        nameEn: 'Filling',
        durationMin: 60,
        price: 900,
      },
    ],
  });

  const names = [
    'Ahmed Mostafa',
    'Fatma Ali',
    'Mohamed Samir',
    'Yasmin Khaled',
    'Omar Tarek',
    'Nada Hesham',
    'Karim Adel',
    'Salma Youssef',
    'Hassan Nabil',
    'Mariam Ehab',
    'Youssef Gamal',
    'Aya Mahmoud',
    'محمود عبد الله',
    'ريم السيد',
    'خالد منصور',
    'هدى إبراهيم',
    'عمر الشريف',
    'سارة حسين',
    'Abdullah Al-Qahtani',
    'Noura Al-Otaibi',
    'Faisal Al-Harbi',
    'Layla Al-Mansoori',
    'Rashid Al-Kuwari',
    'Huda Al-Thani',
  ];
  const patients = await prisma.patient.createManyAndReturn({
    data: names.map((name, i) => ({
      tenantId,
      name,
      phone: `+2010${String(10000000 + i * 7919).slice(0, 8)}`,
      email: i % 3 === 0 ? `patient${i + 1}@example.com` : null, // some patients want email reminders
    })),
  });

  // Walk through every working day from 14 days ago to 14 days ahead and fill about half of the time.
  const now = DateTime.now().setZone(TIMEZONE);
  const appointments = [];
  for (let offset = -14; offset <= 14; offset++) {
    const day = now.plus({ days: offset }).startOf('day');
    const weekday = day.weekday % 7; // Luxon: 1 = Monday ... 7 = Sunday, so % 7 gives 0 = Sunday
    for (const doctor of doctors) {
      if (!doctor.days.includes(weekday) || day.toISODate() === doctor.offDay)
        continue;
      for (const [startTime, endTime] of doctor.blocks) {
        let time = DateTime.fromISO(`${day.toISODate()}T${startTime}`, {
          zone: TIMEZONE,
        });
        const end = DateTime.fromISO(`${day.toISODate()}T${endTime}`, {
          zone: TIMEZONE,
        });
        while (time < end) {
          const service = pick(services);
          const finish = time.plus({ minutes: service.durationMin });
          if (random() < 0.5 && finish <= end) {
            const past = finish < now;
            const roll = random();
            const status = past
              ? roll < 0.75
                ? 'DONE'
                : roll < 0.9
                  ? 'NO_SHOW'
                  : 'CANCELLED'
              : roll < 0.55
                ? 'BOOKED'
                : roll < 0.9
                  ? 'CONFIRMED'
                  : 'CANCELLED';
            appointments.push({
              tenantId,
              staffId: doctor.id,
              serviceId: service.id,
              patientId: pick(patients).id,
              startsAt: time.toJSDate(),
              endsAt: finish.toJSDate(),
              status,
            } as const);
            time = finish; // the next appointment starts after this one, so none overlap
          } else {
            time = time.plus({ minutes: 30 }); // leave a free gap
          }
        }
      }
    }
  }
  await prisma.appointment.createMany({ data: appointments });

  console.log(`Demo clinic ready: ${appointments.length} appointments, ${patients.length} patients.

  Dashboard:     http://localhost:3000/en/login   (or /ar/login)
  Booking page:  http://localhost:3000/en/c/${SLUG}   (or /ar/c/${SLUG})

  Logins (password for all: ${PASSWORD})
    owner@mawid.demo   Owner  - Dr. Sara Adel
    admin@mawid.demo   Admin  - Mona Ibrahim (reception)
    ahmed@mawid.demo   Staff  - Dr. Ahmed Fathy
    nour@mawid.demo    Staff  - Dr. Nour Hassan

  Note: seeded appointments have no email reminder jobs (only real bookings queue them).`);
}

await main().finally(() => prisma.$disconnect());
