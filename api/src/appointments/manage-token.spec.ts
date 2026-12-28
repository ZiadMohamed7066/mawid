import {
  manageLink,
  manageLinkOpen,
  manageToken,
  validManageToken,
} from './manage-token.js';

process.env.MANAGE_SECRET ??= 'test-manage-secret-at-least-32-bytes-long';

describe('manage link token', () => {
  it('accepts the token made for that appointment', () => {
    expect(validManageToken('appt-1', manageToken('appt-1'))).toBe(true);
  });

  it("refuses another appointment's token, an edited token, and junk", () => {
    const token = manageToken('appt-1');
    expect(validManageToken('appt-2', token)).toBe(false);
    const edited = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
    expect(validManageToken('appt-1', edited)).toBe(false);
    expect(validManageToken('appt-1', 'x')).toBe(false);
    expect(validManageToken('appt-1', '')).toBe(false);
  });

  it('builds a link the web app can open', () => {
    expect(manageLink('appt-1', 'en')).toMatch(
      /\/en\/manage\/appt-1\/[\w-]{43}$/,
    );
  });

  it('does not depend on the login secret', () => {
    const before = manageToken('appt-1');
    const jwt = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'a-completely-different-login-secret-123456';
    expect(manageToken('appt-1')).toBe(before);
    process.env.JWT_SECRET = jwt;
  });

  it('stays open until 7 days after the visit ended', () => {
    const endsAt = new Date('2026-12-10T10:00:00Z');
    expect(manageLinkOpen(endsAt, new Date('2026-12-17T10:00:00Z'))).toBe(true);
    expect(manageLinkOpen(endsAt, new Date('2026-12-17T10:00:01Z'))).toBe(false);
  });
});
