/**
 * An email to many people is kept once. What differs from person to person is
 * a mark in it, which is filled in at the moment of sending.
 */
import { escapeHtml } from '../weekly';
import type { MailContent } from './types';

export const NAME_MARK = '[[schola:name]]';
export const UNSUBSCRIBE_MARK = 'https://unsubscribe.invalid/schola';

export function personalize<C extends Pick<MailContent, 'text' | 'html'>>(content: C, name: string, unsubscribeUrl: string | null): C {
  const fill = (s: string, html: boolean) => s
    .split(NAME_MARK).join(html ? escapeHtml(name) : name)
    .split(UNSUBSCRIBE_MARK).join(html ? escapeHtml(unsubscribeUrl ?? '') : unsubscribeUrl ?? '');
  return { ...content, text: fill(content.text, false), html: fill(content.html, true) };
}
