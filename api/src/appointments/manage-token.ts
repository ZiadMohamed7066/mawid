import { createHmac, timingSafeEqual } from 'node:crypto';

// The patient's "manage my booking" link: /{lang}/manage/{appointmentId}/{token}.
// The token is an HMAC of the appointment id with the server secret, so nobody can make one for
// another appointment, and nothing has to be stored. ("manage:" keeps it apart from other uses of the secret.)
// It has its own secret (MANAGE_SECRET), so rotating the login secret (JWT_SECRET) keeps emailed links working.
// Rotating MANAGE_SECRET on purpose kills every link already sent. A link also stops opening
// MANAGE_LINK_DAYS after the visit ended (checked in ManageController against the appointment's time).

/** Days after the visit ends that its link still opens (to see what happened); changes stop at the start time. */
export const MANAGE_LINK_DAYS = 7;

/** False once the link is too old: MANAGE_LINK_DAYS after the visit ended. */
export function manageLinkOpen(endsAt: Date, now = new Date()) {
  return now.getTime() <= endsAt.getTime() + MANAGE_LINK_DAYS * 24 * 60 * 60 * 1000;
}

export function manageToken(appointmentId: string) {
  return createHmac('sha256', process.env.MANAGE_SECRET!)
    .update(`manage:${appointmentId}`)
    .digest('base64url');
}

/** True if the token belongs to this appointment (compared in constant time). */
export function validManageToken(appointmentId: string, token: string) {
  const expected = Buffer.from(manageToken(appointmentId));
  const given = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The full link for an email: the web app's address + language + appointment + token. */
export function manageLink(appointmentId: string, lang: 'ar' | 'en') {
  const web = process.env.WEB_URL ?? 'http://localhost:3000';
  return `${web}/${lang}/manage/${appointmentId}/${manageToken(appointmentId)}`;
}
