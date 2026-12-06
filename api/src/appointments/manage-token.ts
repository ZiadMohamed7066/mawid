import { createHmac, timingSafeEqual } from 'node:crypto';

// The patient's "manage my booking" link: /{lang}/manage/{appointmentId}/{token}.
// The token is an HMAC of the appointment id with the server secret, so nobody can make one for
// another appointment, and nothing has to be stored. ("manage:" keeps it apart from other uses of the secret.)
// shortcut: changing JWT_SECRET makes old links stop working; store a per-appointment token if that matters.

export function manageToken(appointmentId: string) {
  return createHmac('sha256', process.env.JWT_SECRET!)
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
