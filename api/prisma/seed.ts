// Demo data to try the app: three clinics (Riyadh, Dubai, Cairo) with doctors, services, working hours,
// patients and four weeks of visits around today. Run with: npm run seed
// Safe to run again: it replaces the demo clinics and touches nothing else.
// Node runs this TypeScript file directly (built-in type stripping), no build step.
import '../src/env.ts';
import { PrismaClient } from '@prisma/client';
import {
  DEMO_CLINICS,
  DEMO_PASSWORD,
  resetDemoClinics,
} from '../src/demo/demo-data.ts';

const prisma = new PrismaClient();
try {
  const counts = await resetDemoClinics(prisma);
  console.log(
    'Demo clinics ready (password for every account: ' + DEMO_PASSWORD + ')\n',
  );
  for (const clinic of DEMO_CLINICS) {
    console.log(
      `  ${clinic.name} (${clinic.timezone}): ${counts[clinic.key]} visits`,
    );
    console.log(`    Booking page: http://localhost:3000/en/c/${clinic.slug}`);
    for (const person of clinic.people)
      console.log(
        `    ${person.email.padEnd(32)} ${person.role.padEnd(5)}  ${person.name}`,
      );
    console.log('');
  }
  console.log('  Dashboard: http://localhost:3000/en/login (or /ar/login)');
} finally {
  await prisma.$disconnect();
}
