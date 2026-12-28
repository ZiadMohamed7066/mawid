import type { PrismaClient } from '@prisma/client';
import { DateTime } from 'luxon';
// .ts, not .js: `npm run seed` runs this file with Node directly (the build rewrites it to .js).
import { hashPassword } from '../auth/password.ts';

// Three demo clinics in three markets, each with its own week, hours, staff, services and patients,
// plus four weeks of visits around today (two past, two ahead). Used by `npm run seed` and, in demo
// mode, by the nightly reset (demo.processor.ts), so the live demo always looks like a working week.

export const DEMO_PASSWORD = 'password123';

/** Weekdays: 0 = Sunday ... 6 = Saturday. */
type Person = {
  name: string;
  email: string;
  role: 'OWNER' | 'ADMIN' | 'STAFF';
  days: number[];
  hours: [start: string, end: string][] | null; // working blocks per day; null = reception, not bookable
  dayOff?: number; // a whole day off, about this many days ahead
};
type Clinic = {
  key: 'riyadh' | 'dubai' | 'cairo';
  slug: string;
  name: string;
  timezone: string;
  people: Person[];
  services: {
    nameAr: string;
    nameEn: string;
    durationMin: number;
    price: number;
  }[];
  patients: string[];
  phonePrefix: string; // country code and mobile prefix
};

export const DEMO_CLINICS: Clinic[] = [
  {
    key: 'riyadh',
    slug: 'demo-riyadh',
    name: 'Riyadh Smile Dental',
    timezone: 'Asia/Riyadh',
    phonePrefix: '+9665',
    // Sunday to Thursday, a morning and an evening shift (Friday and Saturday are the weekend).
    people: [
      {
        name: 'Dr. Khalid Al-Harbi',
        email: 'owner@riyadh.mawid.demo',
        role: 'OWNER',
        days: [0, 1, 2, 3, 4],
        hours: [
          ['09:00', '12:00'],
          ['16:00', '21:00'],
        ],
      },
      {
        name: 'Reem Al-Shehri',
        email: 'reception@riyadh.mawid.demo',
        role: 'ADMIN',
        days: [],
        hours: null,
      },
      {
        name: 'Dr. Lama Al-Otaibi',
        email: 'lama@riyadh.mawid.demo',
        role: 'STAFF',
        days: [0, 1, 2, 3, 4],
        hours: [['09:00', '15:00']],
        dayOff: 5,
      },
      {
        name: 'Dr. Abdulrahman Al-Qahtani',
        email: 'abdulrahman@riyadh.mawid.demo',
        role: 'STAFF',
        days: [6, 0, 1, 2, 3],
        hours: [['16:00', '22:00']],
      },
    ],
    services: [
      {
        nameAr: 'كشف أسنان',
        nameEn: 'Dental checkup',
        durationMin: 30,
        price: 200,
      },
      {
        nameAr: 'تنظيف أسنان',
        nameEn: 'Scaling and polishing',
        durationMin: 45,
        price: 350,
      },
      {
        nameAr: 'حشو تجميلي',
        nameEn: 'Composite filling',
        durationMin: 60,
        price: 600,
      },
      {
        nameAr: 'تبييض الأسنان',
        nameEn: 'Teeth whitening',
        durationMin: 60,
        price: 1200,
      },
    ],
    patients: [
      'عبدالله القحطاني',
      'نورة العتيبي',
      'فيصل الحربي',
      'سارة الدوسري',
      'محمد الشمري',
      'هند الزهراني',
      'تركي المطيري',
      'ريما السبيعي',
      'Abdulaziz Al-Saud',
      'Maha Al-Ghamdi',
      'Saad Al-Mutairi',
      'Lulwa Al-Rashid',
      'Omar Siddiqui',
      'Fatimah Al-Yami',
      'ماجد العنزي',
      'جواهر القرني',
    ],
  },
  {
    key: 'dubai',
    slug: 'demo-dubai',
    name: 'Al Waha Family Clinic',
    timezone: 'Asia/Dubai',
    phonePrefix: '+9715',
    // Monday to Friday (Saturday and Sunday are the weekend in the UAE); one doctor also works Saturdays.
    people: [
      {
        name: 'Dr. Aisha Al Mansoori',
        email: 'owner@dubai.mawid.demo',
        role: 'OWNER',
        days: [1, 2, 3, 4, 5],
        hours: [
          ['08:00', '13:00'],
          ['14:00', '18:00'],
        ],
      },
      {
        name: 'Joy Santos',
        email: 'reception@dubai.mawid.demo',
        role: 'ADMIN',
        days: [],
        hours: null,
      },
      {
        name: 'Dr. Rahul Menon',
        email: 'rahul@dubai.mawid.demo',
        role: 'STAFF',
        days: [1, 2, 3, 4, 6],
        hours: [['10:00', '19:00']],
      },
      {
        name: 'Dr. Elena Petrova',
        email: 'elena@dubai.mawid.demo',
        role: 'STAFF',
        days: [1, 3, 5],
        hours: [['09:00', '17:00']],
        dayOff: 6,
      },
    ],
    services: [
      {
        nameAr: 'استشارة طبيب عام',
        nameEn: 'GP consultation',
        durationMin: 20,
        price: 300,
      },
      {
        nameAr: 'كشف أطفال',
        nameEn: 'Paediatric visit',
        durationMin: 30,
        price: 350,
      },
      { nameAr: 'تطعيم', nameEn: 'Vaccination', durationMin: 15, price: 150 },
      {
        nameAr: 'فحص شامل',
        nameEn: 'Full health check',
        durationMin: 60,
        price: 900,
      },
    ],
    patients: [
      'Mohammed Al Maktoum',
      'Shamma Al Falasi',
      'Rashid Al Nuaimi',
      'Hessa Al Suwaidi',
      'Priya Sharma',
      'James Carter',
      'Fatima Khan',
      'Ahmed Hassan',
      'Sophie Laurent',
      'Arjun Nair',
      'مريم الكعبي',
      'سيف الشامسي',
      'Olga Ivanova',
      'Daniel Reyes',
      'خليفة المزروعي',
      'Aaliyah Siddiqui',
    ],
  },
  {
    key: 'cairo',
    slug: 'demo-cairo',
    name: 'Nile Dental Clinic',
    timezone: 'Africa/Cairo',
    phonePrefix: '+2010',
    // Saturday to Thursday (Friday is the weekend in Egypt).
    people: [
      {
        name: 'Dr. Sara Adel',
        email: 'owner@cairo.mawid.demo',
        role: 'OWNER',
        days: [0, 1, 2, 3, 4],
        hours: [
          ['09:00', '13:00'],
          ['14:00', '17:00'],
        ],
      },
      {
        name: 'Mona Ibrahim',
        email: 'reception@cairo.mawid.demo',
        role: 'ADMIN',
        days: [],
        hours: null,
      },
      {
        name: 'Dr. Ahmed Fathy',
        email: 'ahmed@cairo.mawid.demo',
        role: 'STAFF',
        days: [6, 0, 1, 2, 3],
        hours: [['12:00', '20:00']],
      },
      {
        name: 'Dr. Nour Hassan',
        email: 'nour@cairo.mawid.demo',
        role: 'STAFF',
        days: [6, 1, 3, 4],
        hours: [['10:00', '18:00']],
        dayOff: 5,
      },
    ],
    services: [
      { nameAr: 'كشف', nameEn: 'Checkup', durationMin: 30, price: 300 },
      {
        nameAr: 'استشارة متابعة',
        nameEn: 'Follow-up',
        durationMin: 15,
        price: 150,
      },
      {
        nameAr: 'تنظيف أسنان',
        nameEn: 'Teeth cleaning',
        durationMin: 45,
        price: 600,
      },
      { nameAr: 'حشو', nameEn: 'Filling', durationMin: 60, price: 900 },
    ],
    patients: [
      'Ahmed Mostafa',
      'Fatma Ali',
      'Mohamed Samir',
      'Yasmin Khaled',
      'Omar Tarek',
      'Nada Hesham',
      'Karim Adel',
      'Salma Youssef',
      'محمود عبد الله',
      'ريم السيد',
      'خالد منصور',
      'هدى إبراهيم',
      'عمر الشريف',
      'سارة حسين',
      'Hassan Nabil',
      'Mariam Ehab',
    ],
  },
];

/** Deletes the demo clinics and creates them again, with visits around `now`. Returns visit counts. */
export async function resetDemoClinics(
  prisma: PrismaClient,
  now = DateTime.now(),
) {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const counts: Record<string, number> = {};
  // One transaction: a visitor never sees a half-reset clinic.
  await prisma.$transaction(
    async (tx) => {
      for (const clinic of DEMO_CLINICS) {
        await deleteClinic(tx, clinic.slug);
        counts[clinic.key] = await createClinic(tx, clinic, passwordHash, now);
      }
    },
    { timeout: 60_000 },
  );
  return counts;
}

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

/** Deletes one clinic and everything in it (children first, because of the foreign keys). */
async function deleteClinic(tx: Tx, slug: string) {
  const old = await tx.tenant.findUnique({ where: { slug } });
  if (!old) return;
  const where = { tenantId: old.id };
  await tx.appointment.deleteMany({ where });
  await tx.patient.deleteMany({ where });
  await tx.workingHours.deleteMany({ where });
  await tx.timeOff.deleteMany({ where });
  await tx.service.deleteMany({ where });
  await tx.user.deleteMany({ where });
  await tx.tenant.delete({ where: { id: old.id } });
}

async function createClinic(
  tx: Tx,
  clinic: Clinic,
  passwordHash: string,
  nowAnywhere: DateTime,
) {
  // The same "random" data on every run (a tiny seeded random number generator), one sequence per clinic.
  let seed = 42 + clinic.slug.length * 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
  const zone = clinic.timezone;
  const now = nowAnywhere.setZone(zone);

  const { id: tenantId } = await tx.tenant.create({
    data: { name: clinic.name, slug: clinic.slug, timezone: zone },
  });

  const doctors: {
    id: string;
    days: number[];
    blocks: [string, string][];
    offDay?: string;
  }[] = [];
  for (const person of clinic.people) {
    const user = await tx.user.create({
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
    await tx.workingHours.createMany({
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
    // The first working day at least `dayOff` days ahead becomes a whole day off.
    let offDay: string | undefined;
    if (person.dayOff) {
      let day = now.startOf('day').plus({ days: person.dayOff });
      while (!person.days.includes(day.weekday % 7))
        day = day.plus({ days: 1 });
      offDay = day.toISODate()!;
      await tx.timeOff.create({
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

  const services = await tx.service.createManyAndReturn({
    data: clinic.services.map((s) => ({ tenantId, ...s })),
  });
  const patients = await tx.patient.createManyAndReturn({
    data: clinic.patients.map((name, i) => ({
      tenantId,
      name,
      phone: `${clinic.phonePrefix}${String(10000000 + i * 7919).slice(0, 8)}`,
      email: i % 3 === 0 ? `patient${i + 1}@example.com` : null, // some patients want email reminders
    })),
  });

  // Every working day from 14 days ago to 14 days ahead, about half full.
  const appointments = [];
  for (let offset = -14; offset <= 14; offset++) {
    const day = now.plus({ days: offset }).startOf('day');
    const weekday = day.weekday % 7; // Luxon: 1 = Monday ... 7 = Sunday, so % 7 gives 0 = Sunday
    for (const doctor of doctors) {
      if (!doctor.days.includes(weekday) || day.toISODate() === doctor.offDay)
        continue;
      for (const [startTime, endTime] of doctor.blocks) {
        let time = DateTime.fromISO(`${day.toISODate()}T${startTime}`, {
          zone,
        });
        const end = DateTime.fromISO(`${day.toISODate()}T${endTime}`, { zone });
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
            time = finish; // the next visit starts after this one, so none overlap
          } else {
            time = time.plus({ minutes: 30 }); // leave a free gap
          }
        }
      }
    }
  }
  await tx.appointment.createMany({ data: appointments });
  return appointments.length;
}
