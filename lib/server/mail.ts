import 'server-only';
import { appendFile } from 'node:fs/promises';
import { createTransport, type Transporter } from 'nodemailer';

const holder = globalThis as unknown as { sjssMailer?: Transporter };

function smtpConfigured() {
  // Browser tests (SJSS_E2E) never send real email, even if .env.local has SMTP settings.
  if (process.env.SJSS_E2E === '1') return false;
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD);
}

function mailer(): Transporter {
  if (!holder.sjssMailer) {
    const port = Number(process.env.SMTP_PORT) || 465;
    holder.sjssMailer = createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465, // 465 = TLS from the start; 587 upgrades with STARTTLS.
      requireTLS: port !== 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
    });
  }
  return holder.sjssMailer;
}

/**
 * The public site address used in email links. It must come from configuration, never
 * from the request's Host header, or an attacker could make reset links point elsewhere.
 */
export function appUrl(): string {
  const configuredUrl = process.env.APP_URL?.replace(/\/+$/, '');
  if (configuredUrl) return configuredUrl;
  if (process.env.NODE_ENV !== 'production') return 'http://localhost:3000';
  throw new Error(
    'APP_URL is not configured. Set it to the site address, e.g. https://example.com.',
  );
}

/** In production, fail fast (before touching any account) if email cannot be sent. */
export function assertMailReady() {
  if (process.env.NODE_ENV !== 'production') return;
  appUrl();
  if (!smtpConfigured())
    throw new Error('Email delivery is not configured. Set the SMTP_* variables.');
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

/** Sends a short email containing one action link. */
export async function sendLinkEmail(options: {
  to: string;
  subject: string;
  intro: string;
  action: string;
  link: string;
  outro: string;
}) {
  const { to, subject, intro, action, link, outro } = options;
  const text = `${intro}\n\n${action}: ${link}\n\n${outro}\n\nSJSS Accounts`;
  const html = `<p>${escapeHtml(intro)}</p><p><a href="${escapeHtml(link)}">${escapeHtml(action)}</a></p><p style="color:#666">${escapeHtml(outro)}</p><p>SJSS Accounts</p>`;
  if (smtpConfigured()) {
    await mailer().sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to,
      subject,
      text,
      html,
    });
    return;
  }
  if (process.env.NODE_ENV === 'production')
    throw new Error('Email delivery is not configured. Set the SMTP_* variables.');
  // Development only: show the link instead of sending it.
  console.info(`\n[dev email] To: ${to}\n[dev email] ${subject}\n[dev email] ${link}\n`);
  if (process.env.DEV_MAIL_FILE)
    await appendFile(process.env.DEV_MAIL_FILE, `${JSON.stringify({ to, subject, link })}\n`);
}
