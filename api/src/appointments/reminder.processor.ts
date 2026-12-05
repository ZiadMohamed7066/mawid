import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { DateTime } from 'luxon';
import nodemailer from 'nodemailer';
import { PrismaService } from '../prisma/prisma.service.js';

// Background worker: BullMQ calls process() when an email job is due (see AppointmentsService).
// Job "send" = the reminder 24h before, job "moved" = the appointment got a new time.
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
    const moved = job.name === 'moved';
    await this.mailer.sendMail({
      from: `"${appointment.tenant.name}" <no-reply@mawid.local>`,
      to: appointment.patient.email,
      subject: moved
        ? `تم تغيير موعدك - Your appointment was moved`
        : `تذكير بموعدك - Appointment reminder`,
      text: [
        `مرحبا ${appointment.patient.name}،`,
        moved
          ? `تم نقل موعد ${appointment.service.nameAr} في ${appointment.tenant.name} إلى`
          : `نذكرك بموعد ${appointment.service.nameAr} في ${appointment.tenant.name}`,
        `${when.setLocale('ar').toFormat('cccc d LLLL، HH:mm')}`,
        '',
        `Hello ${appointment.patient.name},`,
        moved
          ? `Your ${appointment.service.nameEn} at ${appointment.tenant.name} was moved to`
          : `This is a reminder of your ${appointment.service.nameEn} at ${appointment.tenant.name}`,
        `${when.setLocale('en').toFormat('cccc d LLLL, HH:mm')}`,
      ].join('\n'),
    });
  }
}
