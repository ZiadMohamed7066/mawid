import type { Job } from 'bullmq';

const sendMail = vi.fn();
vi.mock('nodemailer', () => ({
  default: { createTransport: () => ({ sendMail }) },
}));
process.env.MANAGE_SECRET ??= 'test-manage-secret-at-least-32-bytes-long';

const { ReminderProcessor } = await import('./reminder.processor.js');

const appointment = (over: Record<string, unknown> = {}) => ({
  id: 'appt-1',
  status: 'BOOKED',
  startsAt: new Date('2026-12-10T08:00:00Z'), // 10:00 in Cairo
  patient: { name: 'Mona', email: 'mona@example.com' },
  service: { nameAr: 'كشف', nameEn: 'Checkup' },
  tenant: { name: 'Nile Dental', timezone: 'Africa/Cairo' },
  ...over,
});

function setup(found: unknown) {
  const prisma = {
    appointment: { findUnique: vi.fn().mockResolvedValue(found) },
  };
  const appointments = { reconcileReminders: vi.fn().mockResolvedValue(2) };
  const processor = new ReminderProcessor(
    prisma as never,
    appointments as never,
    {} as never,
  );
  const run = (name: string) =>
    processor.process({ name, data: { appointmentId: 'appt-1' } } as Job<{
      appointmentId: string;
    }>);
  return { run, appointments };
}

describe('ReminderProcessor', () => {
  beforeEach(() => sendMail.mockReset());

  it('sends nothing for a cancelled or deleted visit, or a patient without email', async () => {
    await setup(appointment({ status: 'CANCELLED' })).run('send');
    await setup(null).run('send');
    await setup(appointment({ patient: { name: 'Mona', email: null } })).run(
      'send',
    );
    expect(sendMail).not.toHaveBeenCalled();
  });

  it.each([
    ['booked', 'Your appointment is booked'],
    ['moved', 'Your appointment was moved'],
    ['send', 'Appointment reminder'],
  ])('a "%s" job sends the matching email', async (name, subject) => {
    await setup(appointment()).run(name);
    expect(sendMail).toHaveBeenCalledOnce();
    const mail = sendMail.mock.calls[0][0];
    expect(mail.to).toBe('mona@example.com');
    expect(mail.subject).toContain(subject);
    expect(mail.text).toContain('10:00'); // the clinic's clock, not UTC
    expect(mail.text).toMatch(/\/ar\/manage\/appt-1\/[\w-]{43}/);
    expect(mail.text).toMatch(/\/en\/manage\/appt-1\/[\w-]{43}/);
  });

  it("sends from MAIL_FROM, under the clinic's name", async () => {
    process.env.MAIL_FROM = 'reminders@mawid.example';
    await setup(
      appointment({
        tenant: { name: 'Dr. "Nile" Dental', timezone: 'Africa/Cairo' },
      }),
    ).run('send');
    delete process.env.MAIL_FROM;
    expect(sendMail.mock.calls[0][0].from).toEqual({
      name: 'Dr. "Nile" Dental',
      address: 'reminders@mawid.example',
    });
  });

  it('lets a failing mail server fail the job, so BullMQ retries it', async () => {
    sendMail.mockRejectedValueOnce(new Error('SMTP down'));
    await expect(setup(appointment()).run('send')).rejects.toThrow('SMTP down');
  });

  it('runs the hourly reconcile instead of sending', async () => {
    const { run, appointments } = setup(appointment());
    await run('reconcile');
    expect(appointments.reconcileReminders).toHaveBeenCalledOnce();
    expect(sendMail).not.toHaveBeenCalled();
  });
});
