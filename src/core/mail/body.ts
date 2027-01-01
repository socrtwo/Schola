/** The parts of an email, written once as plain text and once with formatting. */
import { escapeHtml } from '../weekly';
import type { MailContent } from './types';

export interface BodyItem {
  title: string;
  /** At the end of the line, e.g. the price. */
  right?: string;
  /** In bold red under the title. */
  alert?: string;
  lines: readonly string[];
}
export type BodyPart =
  | { kind: 'text'; text: string; strong?: boolean }
  | { kind: 'small'; text: string }
  | { kind: 'heading'; text: string }
  | { kind: 'items'; items: readonly BodyItem[] }
  | { kind: 'rows'; rows: readonly { label: string; value: string; strong?: boolean }[] };

export const text = (t: string, strong = false): BodyPart => ({ kind: 'text', text: t, strong });
export const small = (t: string): BodyPart => ({ kind: 'small', text: t });
export const heading = (t: string): BodyPart => ({ kind: 'heading', text: t });

function plain(part: BodyPart): string {
  switch (part.kind) {
    case 'text':
    case 'small': return part.text;
    case 'heading': return part.text.toUpperCase();
    case 'items': return part.items.map(i => [
      `• ${i.title}${i.right ? ` (${i.right})` : ''}`, ...(i.alert ? [`  ${i.alert}`] : []), ...i.lines.map(l => `  ${l}`),
    ].join('\n')).join('\n');
    case 'rows': return part.rows.map(r => `${r.label}: ${r.value}`).join('\n');
  }
}

/** Web and email addresses in a text can be clicked. The text is escaped first, so nothing in it can become markup. */
function linked(t: string): string {
  return escapeHtml(t)
    .replace(/\bhttps?:\/\/[^\s<>]+[^\s<>.,;:!?)]/g, url => `<a href="${url}" style="color:#1d4ed8">${url}</a>`)
    .replace(/\r?\n/g, '<br>');
}

function formatted(part: BodyPart): string {
  switch (part.kind) {
    case 'text': return `<p style="margin:0 0 14px${part.strong ? ';font-weight:bold' : ''}">${linked(part.text)}</p>`;
    case 'small': return `<p style="margin:0 0 8px;font-size:15px;color:#374151">${linked(part.text)}</p>`;
    case 'heading': return `<h2 style="font-size:20px;margin:22px 0 8px;border-bottom:2px solid #1e3a5f">${linked(part.text)}</h2>`;
    case 'items': return part.items.map(i => [
      '<div style="margin:0 0 14px">',
      `<div style="font-weight:bold">${linked(i.title)}${i.right ? ` <span style="font-weight:normal">(${linked(i.right)})</span>` : ''}</div>`,
      ...(i.alert ? [`<div style="font-weight:bold;color:#b91c1c">${linked(i.alert)}</div>`] : []),
      ...i.lines.map(l => `<div>${linked(l)}</div>`),
      '</div>',
    ].join('')).join('\n');
    case 'rows': return [
      '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 14px;font-size:18px;line-height:1.5">',
      ...part.rows.map(r => `<tr${r.strong ? ' style="font-weight:bold"' : ''}><td style="padding:0 20px 2px 0;vertical-align:top">${linked(r.label)}</td><td style="padding:0 0 2px;vertical-align:top">${linked(r.value)}</td></tr>`),
      '</table>',
    ].join('');
  }
}

export function writeMail(subject: string, parts: readonly (BodyPart | null | false | undefined)[], attachments: MailContent['attachments'] = []): MailContent {
  const shown = parts.filter((p): p is BodyPart => !!p && (!('text' in p) || p.text.trim() !== ''));
  return {
    // A subject is one line, whatever was typed into a title.
    subject: subject.replace(/\s+/g, ' ').trim(),
    text: `${shown.map((p, i) => `${i > 0 && p.kind === 'heading' ? '\n' : ''}${plain(p)}`).join('\n\n')}\n`,
    html: [
      '<div style="font-family:Arial,Helvetica,sans-serif;font-size:18px;line-height:1.5;color:#111827;max-width:640px">',
      ...shown.map(formatted),
      '</div>',
    ].join('\n'),
    ...(attachments.length ? { attachments: [...attachments] } : {}),
  };
}

/** With the language and the letters it is written in, for mail programs and screen readers. */
export const htmlPage = (subject: string, fragment: string): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject)}</title></head><body style="margin:0;padding:16px;background:#ffffff">${fragment}</body></html>`;
