import nodemailer from 'nodemailer';
import type { Config } from '../config';

export interface MailMessage {
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
}

export interface Mailer {
  send(msg: MailMessage): Promise<void>;
}

/** SMTP mailer; without SMTP settings mails are written to the log so development works offline. */
export function createMailer(config: Config, log: (obj: unknown, msg: string) => void): Mailer {
  const smtp = config.mail.smtp;
  if (!smtp) {
    return {
      async send(msg) {
        log({ mail: { to: msg.to, subject: msg.subject, text: msg.text } }, 'email (SMTP not configured, not sent)');
      },
    };
  }
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
  });
  return {
    async send(msg) {
      await transport.sendMail({ from: config.mail.from, to: msg.to, subject: msg.subject, text: msg.text, html: msg.html, replyTo: msg.replyTo });
    },
  };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const escapeHtml = esc;

/** Minimal branded HTML layout for transactional mail. */
export function mailLayout(opts: { title: string; lines: string[]; action?: { label: string; url: string }; footer?: string }): { html: string; text: string } {
  const body = opts.lines.map((l) => `<p style="margin:0 0 12px;line-height:1.6">${esc(l)}</p>`).join('');
  const button = opts.action
    ? `<p style="margin:24px 0"><a href="${esc(opts.action.url)}" style="background:#2f6bff;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block">${esc(opts.action.label)}</a></p><p style="color:#8f959e;font-size:12px;word-break:break-all">${esc(opts.action.url)}</p>`
    : '';
  const html = `<!doctype html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;background:#f5f6f7;padding:24px;color:#1f2329"><div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;padding:32px"><h2 style="margin:0 0 16px;font-size:20px">${esc(opts.title)}</h2>${body}${button}<p style="color:#8f959e;font-size:12px;margin-top:32px">${esc(opts.footer ?? 'Prototyle')}</p></div></body></html>`;
  const text = [opts.title, '', ...opts.lines, ...(opts.action ? ['', `${opts.action.label}: ${opts.action.url}`] : [])].join('\n');
  return { html, text };
}
