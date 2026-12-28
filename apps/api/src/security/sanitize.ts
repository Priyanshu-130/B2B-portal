/**
 * Strips ASCII control characters (except newline/tab when multiline) and
 * neutralizes raw HTML angle brackets to mitigate stored XSS if values are
 * ever rendered outside React's default escaping (e.g., PDF invoices, emails, CSV).
 */
export function sanitizeString(input: string): string {
  return input
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim();
}

export function sanitizeEmail(input: string): string {
  return sanitizeString(input).toLowerCase();
}
