import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { DateTime } from 'luxon';
import nodemailer from 'nodemailer';
import { PrismaService } from '../prisma/prisma.service.js';

// Background worker: BullMQ calls process() when a reminder job is due (see AppointmentsService.book).
@Processor('reminders')
export class ReminderProcessor extends WorkerHost {
  // In development this goes to Mailpit: open http://localhost:8025 to read the emails.
  private readonly mailer = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 1025),
  });

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async process(job: Job<{ appointmentId: string }>) {
    const appointment = await this.prisma.appointment.findUnique({
      where: { id: job.data.appointmentId },
      include: { patient: true, service: true, tenant: true },
    });
    // Deleted, cancelled, or the patient gave no email: nothing to send.
    if (
      !appointment ||
      appointment.status === 'CANCELLED' ||
      !appointment.patient.email
    )
      return;

    const when = DateTime.fromJSDate(appointment.startsAt, {
      zone: appointment.tenant.timezone,
    });
    await this.mailer.sendMail({
      from: `"${appointment.tenant.name}" <no-reply@mawid.local>`,
      to: appointment.patient.email,
      subject: `تذكير بموعدك - Appointment reminder`,
      text: [
        `مرحبا ${appointment.patient.name}،`,
        `نذكرك بموعد ${appointment.service.nameAr} في ${appointment.tenant.name}`,
        `${when.setLocale('ar').toFormat('cccc d LLLL، HH:mm')}`,
        '',
        `Hello ${appointment.patient.name},`,
        `This is a reminder of your ${appointment.service.nameEn} at ${appointment.tenant.name}`,
        `${when.setLocale('en').toFormat('cccc d LLLL, HH:mm')}`,
      ].join('\n'),
    });
  }
}
