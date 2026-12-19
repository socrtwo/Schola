import { DomainError } from '../domain/errors';
import { genId, isValidEmail, normalizeEmail, normalizeName, phoneDigits } from '../domain/text';
import type { Contact, Db, ReminderLog, Settings } from '../domain/types';

/* ---------- Reminder contacts (walk-ins who are not in the directory) ---------- */

export interface ContactInput { name: string; email?: string; phone?: string; notes?: string }

function cleanContact(input: ContactInput) {
  const name = (input.name ?? '').trim();
  const email = (input.email ?? '').trim();
  const phone = (input.phone ?? '').trim();
  if (!name && !email && !phone) throw new DomainError('contact-empty', 'Enter a name, an email address or a phone number.');
  if (email && !isValidEmail(email)) throw new DomainError('bad-email', 'That email address does not look right.');
  return { name, email, phone, notes: input.notes?.trim() || undefined };
}

/** Two entries are the same contact when email and phone both agree (or, with neither, the name). */
const contactKey = (c: { name: string; email: string; phone: string }): string => {
  const email = normalizeEmail(c.email);
  const phone = phoneDigits(c.phone);
  return `${email}|${phone}|${email || phone ? '' : normalizeName(c.name)}`;
};

export function addContact(db: Db, input: ContactInput): Contact {
  const c: Contact = { id: genId('con-'), ...cleanContact(input) };
  if (db.contacts.some(x => contactKey(x) === contactKey(c))) {
    throw new DomainError('contact-exists', 'That contact is already on the list.');
  }
  db.contacts.push(c);
  return c;
}

export function deleteContact(db: Db, id: string): void {
  db.contacts = db.contacts.filter(c => c.id !== id);
}

export function clearContacts(db: Db): void {
  db.contacts = [];
}

/** Add many contacts, skipping blanks, bad rows and anyone already on the list. */
export function addContacts(db: Db, inputs: ContactInput[]): { added: number; skipped: number } {
  let added = 0;
  let skipped = 0;
  for (const input of inputs) {
    try { addContact(db, input); added++; } catch { skipped++; }
  }
  return { added, skipped };
}

/* ---------- Reminder log ---------- */

const LOG_LIMIT = 200;

export function logReminder(db: Db, entry: Omit<ReminderLog, 'id' | 'sentAt'>, now = Date.now()): ReminderLog {
  const row: ReminderLog = { id: genId('rem-'), sentAt: now, ...entry };
  db.reminderLog = [row, ...db.reminderLog].slice(0, LOG_LIMIT);
  return row;
}

export function clearReminderLog(db: Db): void {
  db.reminderLog = [];
}

/* ---------- Settings ---------- */

export function updateSettings(db: Db, patch: Partial<Settings>): Settings {
  const next: Settings = { ...db.settings, ...patch };
  for (const key of ['orgName', 'orgTagline', 'helpPhone', 'termLabel', 'mailingAddress', 'defaultState', 'preparerName'] as const) {
    next[key] = String(next[key] ?? '').trim();
  }
  if (!Number.isSafeInteger(next.reminderCadenceDays) || next.reminderCadenceDays < 1 || next.reminderCadenceDays > 60) {
    throw new DomainError('bad-cadence', 'Reminder interval must be between 1 and 60 days.');
  }
  if (!['normal', 'large', 'xlarge'].includes(next.textScale)) next.textScale = 'normal';
  db.settings = next;
  return next;
}
