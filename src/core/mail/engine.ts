/**
 * Sends the school's emails: plans what is due (confirmations, the weekly
 * email, reminders), puts what staff ask for in the queue, and empties the
 * queue within the daily limit of the school's mail account. It runs on the
 * server, which calls it every minute (src/server/schoolMail.ts).
 */
import { leaveLink } from './links';
import { buildWeeklyEmail } from '../weekly';
import { personName } from '../people';
import { formatShortDate, sessionsBetween, weekContaining } from '../schedule';
import { SETTINGS_ID, type CollectionName, type Enrollment, type ID, type ISODate, type Offering, type Person, type RecordTypes, type Registration, type SessionLog, type Settings } from '../model';
import type { Permission } from '../roles';
import type { DataStore, Query } from '../store';
import { DomainError } from '../errors';
import { confirmationEmail } from './confirmation';
import { emailsByThemselves, endOfDay, inDays, LOOK_BACK_DAYS, reminderDue, startOfDay, weeklyDue } from './due';
import { byId, confirmationFacts, type MailRecords } from './facts';
import { groupEmail, groupOf, holders, peopleToEmail } from './group';
import { NAME_MARK, personalize, UNSUBSCRIBE_MARK } from './marks';
import { emailProblem, sendableAddress } from './needs';
import { calledOffEmail, cancelledEmail, placeEmail, printerEmail, reminderEmail, testEmail } from './notices';
import type { Claimed, NewMailing, Queue, Settled } from './queue';
import type { SendResult } from './smtp';
import { DAILY_LIMIT, daysForNews, reserve, type CannotEmail, type MailContent, type MailKind, type MailRequest, type SendOutcome } from './types';

export interface OutgoingMail {
  to: { name: string; email: string };
  content: MailContent;
  /** For the mail program's own "unsubscribe" button. */
  unsubscribe: { web: string | null; oneClick: string | null } | null;
  settings: Settings;
}
export type Transport = (mail: OutgoingMail) => Promise<SendResult>;

export interface MailDeps {
  store: DataStore;
  queue: Queue;
  send: Transport;
  /** The address that mail programs call when somebody presses their "unsubscribe" button. */
  oneClickUrl?: (token: string) => string;
  now?: () => Date;
  /** Stop beginning new emails after this long. */
  budgetMs?: number;
}

/** Any one of these permissions is enough to ask for it; the server checks. */
export const MAY_SEND: Record<MailRequest['kind'], readonly Permission[]> = {
  confirmation: ['registrations.edit', 'registrations.enter', 'communications.send'],
  cancelled: ['registrations.edit'],
  place: ['registrations.edit'],
  'called-off': ['offerings.callOff', 'communications.send'],
  weekly: ['communications.send'],
  group: ['communications.send'],
  printer: ['communications.send', 'publicity.edit', 'catalog.edit'],
  test: ['settings.manage'],
};

/** Staff may still be adding to a registration; and a place that was given by mistake can be taken back. */
const SETTLE_MS = 2 * 60_000;
const AT_ONCE = 5;
/** Waiting times after an address did not take an email; after the last one it is given up. */
const AGAIN_MINUTES = [5, 30, 180];

export const dailyLimit = (s: Pick<Settings, 'communications'>): number => Math.max(1, Math.floor(s.communications.dailyLimit ?? DAILY_LIMIT));

/** A request names its ids in its web address, which may not be too long: a large class is read in parts. */
async function among<K extends CollectionName>(store: DataStore, name: K, field: string, ids: readonly (ID | null)[]): Promise<RecordTypes[K][]> {
  const all = [...new Set(ids.filter((x): x is ID => !!x))];
  const parts: Promise<RecordTypes[K][]>[] = [];
  for (let i = 0; i < all.length; i += 80) parts.push(store.collection(name).list({ where: { [field]: { in: all.slice(i, i + 80) } } } as Query<RecordTypes[K]>));
  return (await Promise.all(parts)).flat();
}

const settingsOf = async (store: DataStore): Promise<Settings> => {
  const s = await store.collection('settings').get(SETTINGS_ID);
  if (!s) throw new DomainError('not-set-up', 'The school has not been set up yet.');
  return s;
};

async function recordsFor(store: DataStore, settings: Settings, offeringIds: readonly ID[] | null): Promise<MailRecords> {
  const [offerings, venues, presenters] = await Promise.all([
    offeringIds ? among(store, 'offerings', 'id', offeringIds) : store.collection('offerings').list(),
    store.collection('venues').list(), store.collection('presenters').list(),
  ]);
  return { settings, offerings: byId(offerings), venues: byId(venues), presenters: byId(presenters) };
}

/** Everything a list of registrations needs, in few requests. */
async function aboutRegistrations(store: DataStore, settings: Settings, regs: readonly Registration[]) {
  const ids = regs.map(r => r.id);
  const [enrollments, payments, people] = await Promise.all([
    among(store, 'enrollments', 'registrationId', ids), among(store, 'payments', 'registrationId', ids), among(store, 'people', 'id', regs.map(r => r.personId)),
  ]);
  return { enrollments, payments, people: byId(people), records: await recordsFor(store, settings, enrollments.map(e => e.offeringId)) };
}

async function confirmationMailings(
  store: DataStore, settings: Settings, regs: readonly Registration[], key: (r: Registration) => string, userId: ID | null, now: Date,
): Promise<{ mailings: NewMailing[]; cannot: CannotEmail[] }> {
  const mailings: NewMailing[] = [];
  const cannot: CannotEmail[] = [];
  if (!regs.length) return { mailings, cannot };
  const all = await aboutRegistrations(store, settings, regs);
  for (const reg of regs) {
    const person = all.people.get(reg.personId) ?? null;
    const name = person ? personName(person) : reg.confirmationCode;
    const problem = emailProblem(person);
    const facts = person && confirmationFacts(reg, person, all.enrollments, all.payments, all.records);
    if (problem || !person || !facts) { cannot.push({ personId: reg.personId, name, why: problem ?? 'nothing-to-say' }); continue; }
    mailings.push({
      key: key(reg), kind: 'confirmation', content: confirmationEmail(facts, all.records), news: false, expiresAt: inDays(now, LOOK_BACK_DAYS),
      termId: reg.termId, offeringIds: [...facts.places, ...facts.waiting].map(p => p.offeringId), userId,
      to: [{ personId: person.id, name, email: sendableAddress(person.email)!, registrationId: reg.id }],
    });
  }
  return { mailings, cannot };
}

// ── What is due by itself ───────────────────────────────────────────────────

async function planConfirmations(d: MailDeps, settings: Settings, since: string, now: Date): Promise<void> {
  if (settings.communications.confirmations === false) return;
  const oldest = inDays(now, -LOOK_BACK_DAYS);
  const recent = (await d.store.collection('registrations').list({ where: { createdAt: { gte: since > oldest ? since : oldest } } }))
    .filter(r => r.status !== 'cancelled' && emailsByThemselves(settings, r, since, now) && !r.confirmation.emailedAt && now.getTime() - Date.parse(r.createdAt) >= SETTLE_MS);
  const key = (r: Registration) => `confirmation:${r.id}`;
  const known = await d.queue.known(recent.map(key));
  const todo = recent.filter(r => !known.has(key(r))).slice(0, 50);
  for (const m of (await confirmationMailings(d.store, settings, todo, key, null, now)).mailings) await d.queue.add(m);
}

export interface WeeklyInput { store: DataStore; settings: Settings; weekStart: ISODate; note: string; registerUrl: string | null; unsubscribe: boolean }

export async function weeklyContent({ store, settings, weekStart, note, registerUrl, unsubscribe }: WeeklyInput) {
  const week = weekContaining(weekStart, settings.weekStartsOn);
  const [records, sessions] = await Promise.all([recordsFor(store, settings, null), store.collection('sessions').list({ where: { date: { gte: week.start, lte: week.end } } })]);
  return buildWeeklyEmail({
    org: settings.org, offeringKinds: settings.offeringKinds, week, offerings: [...records.offerings.values()], presenters: [...records.presenters.values()],
    venues: [...records.venues.values()], sessions, intro: note, registerUrl, unsubscribeUrl: unsubscribe ? UNSUBSCRIBE_MARK : null,
  });
}

/** Mail accounts take about 25 MB, and a file grows by a third on its way. */
const LARGEST_FILES = 18 * 1_048_576;

const registerUrl = (settings: Settings, siteUrl: string | null) => (siteUrl && settings.registration.publicFormEnabled ? `${siteUrl}#/register` : null);

async function weeklyMailing(d: MailDeps, settings: Settings, siteUrl: string | null, weekStart: ISODate, note: string, key: string, userId: ID | null, now: Date) {
  const email = await weeklyContent({ store: d.store, settings, weekStart, note, registerUrl: registerUrl(settings, siteUrl), unsubscribe: !!siteUrl });
  const { to } = groupOf({ who: 'news' }, { people: await d.store.collection('people').list(), enrollments: [], offerings: [], presenters: [] });
  // After two days it is old news; but a list that is longer than the daily limit allows needs its days.
  const days = Math.min(6, 1 + daysForNews(to.length, dailyLimit(settings)));
  const mailing: NewMailing = {
    key, kind: 'weekly', content: { subject: email.subject, text: email.text, html: email.html }, news: true, expiresAt: inDays(now, days),
    termId: settings.currentTermId, offeringIds: email.offeringIds, userId, to,
  };
  return { mailing, empty: !email.days.length };
}

async function planWeekly(d: MailDeps, settings: Settings, siteUrl: string | null, since: string | null, now: Date): Promise<void> {
  const due = weeklyDue(settings, now, since);
  if (!due) return;
  const key = `weekly:${due.date}`;
  if ((await d.queue.known([key])).has(key)) return;
  const note = settings.communications.weeklyNote?.week === due.week.start ? settings.communications.weeklyNote.text : '';
  const { mailing, empty } = await weeklyMailing(d, settings, siteUrl, due.week.start, note, key, null, now);
  // Nobody wants an email that says that there is nothing, nor the same one twice because staff already sent it.
  if ((empty && !note.trim()) || !mailing.to.length) return;
  const sentBefore = await d.store.collection('messages').list({ where: { purpose: 'weekly', createdAt: { gte: inDays(now, -7) } } });
  if (sentBefore.some(m => m.subject === mailing.content.subject && m.status !== 'failed')) return;
  await d.queue.add(mailing);
}

const notHeld = (sessions: readonly SessionLog[]) => new Set(sessions.filter(s => !s.held).map(s => `${s.offeringId}|${s.date}`));

/** People grouped by which of these offerings they come to, so that everybody in a group gets the same words. */
function byOfferings(offerings: readonly Offering[], people: readonly Person[], enrollments: readonly Enrollment[]): { offerings: Offering[]; people: Person[] }[] {
  const groups = new Map<string, { offerings: Offering[]; people: Person[] }>();
  for (const p of people) {
    const theirs = offerings.filter(o => enrollments.some(e => e.personId === p.id && e.offeringId === o.id && e.status === 'enrolled'));
    if (!theirs.length) continue;
    const key = theirs.map(o => o.id).join();
    groups.set(key, { offerings: theirs, people: [...groups.get(key)?.people ?? [], p] });
  }
  return [...groups.values()];
}

async function peopleIn(store: DataStore, offeringIds: readonly ID[], waitlist = false) {
  const enrollments = await among(store, 'enrollments', 'offeringId', offeringIds);
  const people = await among(store, 'people', 'id', enrollments.filter(e => e.status !== 'cancelled').map(e => e.personId));
  return { enrollments, people: holders(new Set(offeringIds), waitlist, { people, enrollments }) };
}

async function planReminders(d: MailDeps, settings: Settings, now: Date): Promise<void> {
  const date = reminderDue(settings, now);
  if (!date) return;
  const published = await d.store.collection('offerings').list({ where: { status: 'published' } });
  const off = notHeld(await d.store.collection('sessions').list({ where: { date } }));
  const offerings = sessionsBetween(published, date, date).map(s => s.offering).filter(o => !off.has(`${o.id}|${date}`));
  const keyOf = (ids: readonly ID[]) => `reminder:${date}:${ids.join()}`;
  if (!offerings.length) return;
  const day = `reminder:${date}`;
  if ((await d.queue.known([day])).has(day)) return;
  const { people, enrollments } = await peopleIn(d.store, offerings.map(o => o.id));
  const records = await recordsFor(d.store, settings, offerings.map(o => o.id));
  const groups = byOfferings(offerings, people, enrollments).map((g, i) => ({ ...g, to: peopleToEmail(g.people).to, key: i === 0 ? day : keyOf(g.offerings.map(o => o.id)) })).filter(g => g.to.length);
  for (const g of groups.reverse()) {
    await d.queue.add({
      key: g.key, kind: 'reminder', content: reminderEmail(NAME_MARK, date, g.offerings, records), news: false, expiresAt: startOfDay(date, settings.timezone),
      termId: settings.currentTermId, offeringIds: g.offerings.map(o => o.id), userId: null, to: g.to,
    });
  }
}

// ── What staff ask for ──────────────────────────────────────────────────────

/** Two presses on the same button within a minute are one request. */
const requestKey = (kind: MailKind, what: string, now: Date) => `${kind}:${what}:${now.toISOString().slice(0, 16)}`;
const unique = (ids: readonly ID[]): ID[] => [...new Set(ids)];

/** Puts an email in the queue; `test` sends it at once and throws when the mail account does not take it. */
export async function handleRequest(d: MailDeps, req: MailRequest, userId: ID | null): Promise<SendOutcome> {
  const now = d.now?.() ?? new Date();
  const { store, queue } = d;
  const settings = await settingsOf(store);
  if (req.kind === 'test') {
    const email = sendableAddress(req.to);
    if (!email) throw new DomainError('bad-address', 'That email address does not look right.');
    const r = await d.send({ to: { name: '', email }, content: testEmail(await recordsFor(store, settings, []), now), unsubscribe: null, settings });
    if (r.result !== 'sent') throw new DomainError('not-sent', r.error);
    return { queued: 1, cannot: [] };
  }
  const { on, siteUrl } = await queue.state();
  if (!on) throw new DomainError('sending-off', 'Sending is switched off. An administrator can switch it on in Settings, under Email.');

  const out: SendOutcome = { queued: 0, cannot: [] };
  const add = async (m: NewMailing) => {
    if (!m.to.length) return;
    await queue.add(m);
    out.queued += m.to.length;
  };
  const common = { news: false, userId, termId: settings.currentTermId };

  switch (req.kind) {
    case 'confirmation': {
      const regs = await among(store, 'registrations', 'id', req.registrationIds);
      const first = (r: Registration) => `confirmation:${r.id}`;
      // The one that goes out by itself and the first one asked for are the same email.
      const known = await queue.known(regs.map(first));
      const key = (r: Registration) => (known.has(first(r)) || r.confirmation.emailedAt ? requestKey('confirmation', r.id, now) : first(r));
      const made = await confirmationMailings(store, settings, regs, key, userId, now);
      for (const m of made.mailings) await add(m);
      out.cannot.push(...made.cannot);
      return out;
    }
    case 'cancelled':
    case 'place': {
      const enrollments = (await among(store, 'enrollments', 'id', req.enrollmentIds))
        .filter(e => e.status === (req.kind === 'cancelled' ? 'cancelled' : 'enrolled'));
      const people = await among(store, 'people', 'id', enrollments.map(e => e.personId));
      const records = await recordsFor(store, settings, enrollments.map(e => e.offeringId));
      const regs = byId(await among(store, 'registrations', 'id', enrollments.map(e => e.registrationId)));
      for (const personId of unique(enrollments.map(e => e.personId))) {
        const theirs = enrollments.filter(e => e.personId === personId);
        const person = people.find(p => p.id === personId) ?? null;
        const name = person ? personName(person) : 'Somebody';
        const problem = emailProblem(person);
        const code = theirs.map(e => (e.registrationId ? regs.get(e.registrationId)?.confirmationCode : null)).find(Boolean) ?? null;
        const content = req.kind === 'cancelled' ? cancelledEmail(name, theirs, req.note, records) : placeEmail(name, code, theirs, req.note, records);
        if (problem || !person || !content) { out.cannot.push({ personId, name, why: problem ?? 'nothing-to-say' }); continue; }
        await add({
          ...common, key: requestKey(req.kind, theirs.map(e => e.id).sort().join(), now), kind: req.kind, content, expiresAt: inDays(now, 7),
          offeringIds: theirs.map(e => e.offeringId), to: [{ personId, name, email: sendableAddress(person.email)! }],
        });
      }
      return out;
    }
    case 'called-off': {
      const sessions = (await store.collection('sessions').list({ where: { date: req.date } })).filter(s => !s.held && req.offeringIds.includes(s.offeringId));
      if (!sessions.length) throw new DomainError('not-called-off', `None of these classes is called off on ${formatShortDate(req.date)}.`);
      const ids = sessions.map(s => s.offeringId);
      const records = await recordsFor(store, settings, ids);
      const offerings = ids.map(id => records.offerings.get(id)).filter((o): o is Offering => !!o);
      const { people, enrollments } = await peopleIn(store, ids);
      const reason = (id: ID) => sessions.find(s => s.offeringId === id)?.calledOffReason;
      for (const g of byOfferings(offerings, people, enrollments)) {
        const { to, cannot } = peopleToEmail(g.people);
        out.cannot.push(...cannot);
        await add({
          ...common, key: requestKey('called-off', `${req.date}:${g.offerings.map(o => o.id).join()}`, now), kind: 'called-off',
          content: calledOffEmail(NAME_MARK, req.date, g.offerings.map(offering => ({ offering, reason: reason(offering.id) })), req.note, records),
          expiresAt: endOfDay(req.date, settings.timezone), offeringIds: g.offerings.map(o => o.id), to,
        });
      }
      return out;
    }
    case 'weekly': {
      const { mailing } = await weeklyMailing(d, settings, siteUrl, req.weekStart, req.note ?? '', requestKey('weekly', req.weekStart, now), userId, now);
      await add(mailing);
      return out;
    }
    case 'group': {
      if (!req.subject.trim() || !req.text.trim()) throw new DomainError('empty', 'Write a subject and a text first.');
      const [people, enrollments, offerings, presenters] = await Promise.all([
        store.collection('people').list(), store.collection('enrollments').list(), store.collection('offerings').list(), store.collection('presenters').list(),
      ]);
      const group = groupOf(req.audience, { people, enrollments, offerings, presenters });
      const a = req.audience;
      out.cannot.push(...group.cannot);
      await add({
        ...common, key: requestKey('group', `${JSON.stringify(a)}:${req.subject.trim()}`, now), kind: 'group', news: a.who === 'news',
        content: groupEmail(req.subject, req.text, a, await recordsFor(store, settings, []), !!siteUrl), expiresAt: inDays(now, 7),
        termId: 'termId' in a ? a.termId : settings.currentTermId, offeringIds: a.who === 'offerings' ? a.offeringIds : [], to: group.to,
      });
      return out;
    }
    case 'printer': {
      const email = sendableAddress(settings.communications.printerEmail);
      if (!email) throw new DomainError('no-printer', 'The address of the printer is missing or not right. Enter it in Settings, under Email.');
      const files = await among(store, 'attachments', 'id', req.attachmentIds);
      if (!files.length || files.length < unique(req.attachmentIds).length) throw new DomainError('no-file', 'The file to send is no longer there. Nothing was sent.');
      const size = files.reduce((n, f) => n + f.size, 0);
      if (size > LARGEST_FILES) throw new DomainError('too-large', `The file has ${Math.ceil(size / 1_048_576)} MB, and most mail accounts take no more than ${LARGEST_FILES / 1_048_576} MB. Save the PDF and bring it to the printer on a memory stick. Nothing was sent.`);
      const content = printerEmail(req.subject, req.text, await recordsFor(store, settings, []));
      await add({
        ...common, key: requestKey('printer', files.map(f => f.id).sort().join(), now), kind: 'printer', expiresAt: inDays(now, 7), offeringIds: [],
        content: { ...content, attachments: files.map(f => ({ name: f.name, type: f.mimeType, blobKey: f.blobKey })) },
        to: [{ personId: null, name: settings.communications.printerName?.trim() || 'Printer', email }],
      });
      return out;
    }
  }
}

// ── Emptying the queue ──────────────────────────────────────────────────────

/** The confirmation went out: its registration says so. Somebody else may be changing the registration just now. */
async function noteConfirmation(store: DataStore, registrationId: ID, at: string): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    const reg = await store.collection('registrations').get(registrationId);
    if (!reg) return;
    try {
      await store.collection('registrations').update(reg.id, { confirmation: { ...reg.confirmation, emailedAt: at } }, { expectedVersion: reg.version });
      return;
    } catch { /* read it again */ }
  }
}

function settled(r: SendResult, attempts: number, now: Date): Settled {
  const after = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();
  switch (r.result) {
    case 'sent': return { status: 'sent' };
    case 'refused':
    case 'uncertain': return { status: 'failed', error: r.error };
    case 'later': return attempts < AGAIN_MINUTES.length
      ? { status: 'waiting', nextTryAt: after(AGAIN_MINUTES[attempts]), error: r.error, counted: true } : { status: 'failed', error: r.error };
    case 'stop': return { status: 'waiting', nextTryAt: after(15), error: r.error, counted: false };
  }
}

export interface RunReport { sent: number; failed: number; problem: string | null }

async function deliver(d: MailDeps, settings: Settings, siteUrl: string | null): Promise<RunReport> {
  const clock = d.now ?? (() => new Date());
  const began = Date.now();
  const limit = dailyLimit(settings);
  let used = await d.queue.sentSince(inDays(clock(), -1));
  const out: RunReport = { sent: 0, failed: 0, problem: null };
  while (Date.now() - began < (d.budgetMs ?? 45_000)) {
    const left = limit - used;
    if (left <= 0) { out.problem = `The limit of ${limit} emails a day is reached. The others follow as soon as it allows.`; break; }
    const newsToo = left > reserve(limit);
    const batch = await d.queue.claim(Math.min(AT_ONCE, newsToo ? left - reserve(limit) : left), { newsToo, now: clock().toISOString() });
    if (!batch.length) break;
    for (const c of batch) {
      // After trouble with the mail account the rest of the batch goes back untried.
      const r: SendResult = out.problem ? { result: 'stop', error: out.problem } : await sendOne(d, c, settings, siteUrl);
      const now = clock();
      const s = settled(r, c.attempts, now);
      await d.queue.settle(c.id, s, now.toISOString());
      if (r.result === 'sent') {
        out.sent += 1;
        used += 1;
        if (c.kind === 'confirmation' && c.registrationId) await noteConfirmation(d.store, c.registrationId, now.toISOString());
      } else if (s.status === 'failed') out.failed += 1;
      if (r.result === 'stop') out.problem = r.error;
    }
    if (out.problem) break;
  }
  return out;
}

async function sendOne(d: MailDeps, c: Claimed, settings: Settings, siteUrl: string | null): Promise<SendResult> {
  const token = c.news && c.personId ? await d.queue.leaveToken(c.personId) : null;
  const web = token && siteUrl ? leaveLink(siteUrl, token) : null;
  try {
    return await d.send({
      to: { name: c.name, email: c.email }, content: personalize(c.content, c.name, web), settings,
      unsubscribe: token ? { web, oneClick: d.oneClickUrl?.(token) ?? null } : null,
    });
  } catch (err) {
    return { result: 'later', error: err instanceof Error ? err.message : String(err) };
  }
}

/** One turn of the clock. Never throws: what went wrong is in the report. */
export async function runMail(d: MailDeps): Promise<RunReport> {
  const now = d.now?.() ?? new Date();
  const problems: string[] = [];
  let out: RunReport = { sent: 0, failed: 0, problem: null };
  try {
    const { on, since, siteUrl } = await d.queue.state();
    if (!on) return out;
    const settings = await settingsOf(d.store);
    const plan = async (what: string, work: () => Promise<void>) => {
      try { await work(); } catch (err) { problems.push(`${what} could not be prepared: ${err instanceof Error ? err.message : String(err)}`); }
    };
    await plan('The confirmations', () => planConfirmations(d, settings, since ?? now.toISOString(), now));
    await plan('The reminders', () => planReminders(d, settings, now));
    await plan('The weekly email', () => planWeekly(d, settings, siteUrl, since, now));
    out = await deliver(d, settings, siteUrl);
  } catch (err) {
    problems.push(err instanceof Error ? err.message : String(err));
  }
  out.problem = [...problems, ...(out.problem ? [out.problem] : [])].join(' ') || null;
  await d.queue.report({ at: now.toISOString(), problem: out.problem }).catch(() => undefined);
  return out;
}
