/** Words that several messages share. */
import type { Settings } from '../model';
import { formatPhone } from '../text';
import { schoolName } from '../weekly';

export const sentence = (...parts: (string | null | undefined | false)[]): string => parts.filter(Boolean).join(' ');

/** "reply to this email or call (555) 555-0100". In a letter there is nothing to reply to. */
export function contactWords(s: Pick<Settings, 'org' | 'communications'>, byEmail: boolean): string {
  const phone = s.org.phone?.trim() ? `call ${formatPhone(s.org.phone)}` : '';
  const address = s.org.email?.trim();
  const email = byEmail ? 'reply to this email' : address ? `write to ${address}` : '';
  return [email, phone].filter(Boolean).join(' or ') || 'contact the office';
}

/** The school's name as people say it, and the lines at the foot of a message. */
export function org(s: Pick<Settings, 'org'>): { name: string; lines: string[] } {
  const o = s.org;
  const city = [o.city?.trim(), [o.state, o.zip].map(x => x?.trim()).filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return {
    name: schoolName(o),
    lines: [o.name?.trim() || schoolName(o), [o.street?.trim(), city].filter(Boolean).join(', '), o.phone?.trim() ? formatPhone(o.phone) : ''].filter(Boolean),
  };
}
