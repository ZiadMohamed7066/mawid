import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job, Queue } from 'bullmq';
import { AppointmentsService } from './appointments.service.js';
import { DateTime } from 'luxon';
import nodemailer from 'nodemailer';
import { PrismaService } from '../prisma/prisma.service.js';
import { acrossTenants } from '../prisma/tenant-scope.js';
import { manageLink } from './manage-token.js';

// Background worker: BullMQ calls process() when an email job is due (see AppointmentsService).
// Jobs: "booked" = confirmation right after booking, "send" = the reminder 24h before,
// "moved" = the appointment got a new time. Every email has the patient's link to cancel or change it.
@Processor('reminders')
export class ReminderProcessor extends WorkerHost {
  // In development this goes to Mailpit: open http://localhost:8025 to read the emails.
  // In production, a mail provider (port 587, with SMTP_USER/SMTP_PASS); STARTTLS is used when offered.
  private readonly mailer = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 1025),
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
  });

  constructor(
    private readonly prisma: PrismaService,
    private readonly appointments: AppointmentsService,
    @InjectQueue('reminders') private readonly queue: Queue,
  ) {
    super();
  }

  /** Every hour, put back reminders that could not be queued (see AppointmentsService.reconcileReminders). */
  async onModuleInit() {
    await this.queue.upsertJobScheduler(
      'reconcile',
      { every: 60 * 60 * 1000 },
      { name: 'reconcile', opts: { removeOnComplete: true, removeOnFail: 50 } },
    );
  }

  // Jobs run outside any request, for every clinic: the one deliberate cross-clinic worker.
  process(job: Job<{ appointmentId: string }>) {
    return acrossTenants(() => this.run(job));
  }

  private async run(job: Job<{ appointmentId: string }>) {
    if (job.name === 'reconcile') return this.appointments.reconcileReminders();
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
    const { patient, service, tenant } = appointment;
    // One line per language for each kind of email, then the time and the link to cancel or change it.
    const text = {
      booked: {
        subject: 'تم تأكيد حجزك - Your appointment is booked',
        ar: `تم حجز موعد ${service.nameAr} في ${tenant.name}`,
        en: `Your ${service.nameEn} at ${tenant.name} is booked for`,
      },
      moved: {
        subject: 'تم تغيير موعدك - Your appointment was moved',
        ar: `تم نقل موعد ${service.nameAr} في ${tenant.name} إلى`,
        en: `Your ${service.nameEn} at ${tenant.name} was moved to`,
      },
      send: {
        subject: 'تذكير بموعدك - Appointment reminder',
        ar: `نذكرك بموعد ${service.nameAr} في ${tenant.name}`,
        en: `This is a reminder of your ${service.nameEn} at ${tenant.name}`,
      },
    }[job.name as 'booked' | 'moved' | 'send'];

    await this.mailer.sendMail({
      // The clinic's name, sent from our own domain (SPF/DKIM pass); an object so nodemailer quotes the name.
      from: {
        name: tenant.name,
        address: process.env.MAIL_FROM ?? 'no-reply@mawid.local',
      },
      to: appointment.patient.email, // checked above: not null
      subject: text.subject,
      text: [
        `مرحبا ${patient.name}،`,
        text.ar,
        when.setLocale('ar').toFormat('cccc d LLLL، HH:mm'),
        `لإلغاء الموعد أو تغييره: ${manageLink(appointment.id, 'ar')}`,
        '',
        `Hello ${patient.name},`,
        text.en,
        when.setLocale('en').toFormat('cccc d LLLL, HH:mm'),
        `To cancel or change it: ${manageLink(appointment.id, 'en')}`,
      ].join('\n'),
    });
  }
}
