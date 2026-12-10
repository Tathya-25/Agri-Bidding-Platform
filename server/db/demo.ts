// Seeded demo accounts (see seed.ts). The login page offers one-click sign-in
// for these only when DEMO_MODE=true; it still goes through the normal /login.

export const DEMO_EMAIL_DOMAIN = 'agribids.demo';
export const DEMO_PASSWORD = 'demo1234';

export function isDemoEmail(email: string): boolean {
  return email.toLowerCase().endsWith(`@${DEMO_EMAIL_DOMAIN}`);
}
