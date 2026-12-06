import { manageLink, manageToken, validManageToken } from './manage-token.js';

process.env.JWT_SECRET ??= 'test-secret-that-is-at-least-32-bytes-long';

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
});
