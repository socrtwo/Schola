/**
 * Reads the catalog like a proofreader: what is missing, what contradicts
 * itself, what will not print well. It only points things out.
 */
import { roomConflicts } from '../conflicts';
import { holidayOn, weekdayName } from '../holidays';
import type { DayOff, ID, ISODate, Offering } from '../model';
import { parseRuns } from '../page/text';
import { pictureKey, printSharpness, type Page, type PictureSizes, type TextStyle } from '../page/types';
import { formatShortDate, noMeetings, sessionDates, weekdayOf } from '../schedule';
import { pictureOf, presentersOf, venuesUsed, type CatalogPages, type CatalogRecords } from './layout';
import { offeringsLeftOut, sectionName } from './sections';
import type { CatalogSection } from './types';
import { MONTHS, printedDay } from './when';

export type CheckGroup = 'contents' | 'offerings' | 'dates' | 'pictures';
export interface CatalogCheck {
  key: string;
  group: CheckGroup;
  /** 'fix' = the catalog should not be printed like this; 'look' = perhaps meant. */
  level: 'fix' | 'look';
  what: string;
  problem: string;
  /** What to open to put it right. */
  open: { kind: 'offering' | 'presenter' | 'section' | 'venue'; id: ID } | null;
}
export const CHECK_GROUPS: Record<CheckGroup, string> = { contents: 'What is in the catalog', offerings: 'Offerings', dates: 'Dates and rooms', pictures: 'Pictures and letters' };

/** Under this many pixels to an inch a picture looks rough on paper. */
export const ROUGH = 130;

export interface CheckInput {
  sections: readonly CatalogSection[];
  records: CatalogRecords;
  /** Every offering of the term, also those that are not printed. */
  all: readonly Offering[];
  daysOff: readonly DayOff[];
  layout: CatalogPages | null;
  sizes: PictureSizes;
  /** Pictures that can be shown but not put into a PDF. */
  unprintable: ReadonlySet<string>;
  /** Characters of a text the typeface does not have; empty while the letters are loading. */
  missingLetters: (text: string, style: TextStyle) => string[];
}

const named = (o: Offering) => [o.number.trim(), o.title.trim() || 'Untitled'].filter(Boolean).join(' ');
const DAY = '(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)';

/** "Monday, February 2" in a text, where February 2 is not a Monday that year. */
export function wrongWeekdays(text: string, year: number): string[] {
  const out: string[] = [];
  const re = new RegExp(`${DAY},? (${MONTHS.join('|')}) (\\d{1,2})(?:,? (\\d{4}))?(?!\\d)`, 'g');
  for (const m of text.matchAll(re)) {
    const [, day, month, d, y] = m;
    const date: ISODate = `${y ?? year}-${String(MONTHS.indexOf(month) + 1).padStart(2, '0')}-${d.padStart(2, '0')}`;
    if (Number(d) < 1 || Number(d) > 31 || weekdayOf(date) < 0) continue;
    const real = weekdayName(date);
    if (real && real !== day) out.push(`“${m[0]}” is a ${real}${y ? '' : ` in ${year}`}`);
  }
  return out;
}

/** A year before the term's in a text that was probably taken over from an older catalog. */
export function oldTerms(text: string, year: number): string[] {
  const found = [...text.matchAll(/\b(Spring|Summer|Fall|Autumn|Winter|January|February|March|April|May|June|July|August|September|October|November|December)(?: \d{1,2},)? (20\d\d)\b/g)];
  return [...new Set(found.filter(m => Number(m[2]) < year).map(m => m[0]))];
}

export function checkCatalog(input: CheckInput): CatalogCheck[] {
  const { sections, records, all, daysOff, layout, sizes, unprintable } = input;
  const { term, offerings } = records;
  const out: CatalogCheck[] = [];
  const add = (group: CheckGroup, level: CatalogCheck['level'], key: string, what: string, problem: string, open: CatalogCheck['open'] = null) => out.push({ key: `${key}:${open?.id ?? ''}:${out.length}`, group, level, what, problem, open });
  const printed = sections.filter(s => s.include);
  const at = (o: Offering) => ({ kind: 'offering' as const, id: o.id });
  const year = Number((term?.startDate ?? sessionDates(offerings[0]?.schedule ?? { kind: 'tba' })[0] ?? '').slice(0, 4)) || null;

  // ── What is in the catalog ─────────────────────────────────────────────────
  if (!offerings.length) add('contents', 'fix', 'empty', term?.name ?? 'This term', 'No offering is published yet. Only published offerings are printed.');
  for (const o of offeringsLeftOut(sections, records.settings.offeringKinds, offerings)) add('contents', 'fix', 'nowhere', named(o), 'No section of the catalog prints this kind of offering.', at(o));
  const drafts = all.filter(o => o.status === 'draft');
  for (const o of drafts) add('contents', 'look', 'draft', named(o), 'Still a draft, so it is not printed.', at(o));
  for (const s of printed) {
    const here = { kind: 'section' as const, id: s.id };
    const name = sectionName(s);
    if (s.type === 'text' && !s.body.trim() && !pictureKey(s.picture)) add('contents', 'fix', 'blank', name, 'Has no text.', here);
    if (s.type === 'officers' && !s.groups.some(g => g.lines.trim())) add('contents', 'fix', 'blank', name, 'Has no names.', here);
    if (s.type === 'offerings' && layout && !layout.sections.some(p => p.id === s.id) && offerings.length) add('contents', 'look', 'blank', name, 'No offering of these kinds is published, so the section is left out.', here);
    if (year) {
      const text = s.type === 'text' || s.type === 'title' ? s.body : s.type === 'form' ? s.notice : s.type === 'offerings' ? s.intro : '';
      for (const t of oldTerms(`${s.heading}\n${text}`, year)) add('contents', 'look', 'old', name, `Mentions ${t}. Is that still right?`, here);
      for (const t of wrongWeekdays(text, year)) add('dates', 'fix', 'weekday', name, `${t}.`, here);
    }
  }

  // ── Offerings ──────────────────────────────────────────────────────────────
  const numbers = new Map<string, Offering>();
  for (const o of offerings) {
    const item = noMeetings(o.schedule);
    const gaps = [
      !o.number.trim() && 'the number', !item && o.schedule.kind === 'tba' && 'the dates', o.schedule.kind !== 'tba' && !o.schedule.start && 'the time',
      !item && !o.venueId && !o.locationNote?.trim() && 'the room', !item && !o.presenterIds.length && 'the presenter', !(o.catalogBlurb?.trim() || o.description.trim()) && 'the text',
    ].filter((g): g is string => !!g);
    if (gaps.length) add('offerings', 'fix', 'gap', named(o), `Without ${gaps.length > 1 ? `${gaps.slice(0, -1).join(', ')} and ${gaps[gaps.length - 1]}` : gaps[0]}.`, at(o));
    const same = o.number.trim() ? numbers.get(o.number.trim().toLowerCase()) : undefined;
    if (same) add('offerings', 'fix', 'number', `Number ${o.number.trim()}`, `Used for “${same.title}” and for “${o.title}”.`, at(o));
    else numbers.set(o.number.trim().toLowerCase(), o);
    if (o.minimum && o.capacity !== null && o.minimum > o.capacity) add('offerings', 'fix', 'size', named(o), `The minimum of ${o.minimum} is more than the maximum of ${o.capacity}.`, at(o));
    const own = [o.subtitle, o.catalogBlurb?.trim() || o.description, ...(o.topics ?? []).flatMap(t => [t.title, t.text])].filter(Boolean).join('\n');
    if (year) {
      for (const t of oldTerms(own, year)) add('offerings', 'look', 'old', named(o), `The text mentions ${t}. Is that still right?`, at(o));
      for (const t of wrongWeekdays(own, year)) add('dates', 'fix', 'weekday', named(o), `In the text, ${t}.`, at(o));
    }
    const dates = sessionDates(o.schedule);
    for (const t of o.topics ?? []) if (!dates.includes(t.date)) add('dates', 'fix', 'topic', named(o), `“${t.title || 'A subject'}” is planned for ${formatShortDate(t.date)}, on which it does not meet.`, at(o));
    for (const d of dates) {
      const h = holidayOn(d, daysOff);
      if (h) add('dates', h.kind === 'school' ? 'fix' : 'look', 'holiday', named(o), `Meets on ${printedDay(d)}: ${h.name}.`, at(o));
    }
    if (term?.startDate && term.endDate) {
      const outside = dates.filter(d => d < term.startDate! || d > term.endDate!);
      if (outside.length) add('dates', 'look', 'outside', named(o), `Meets on ${printedDay(outside[0])}${outside.length > 1 ? ` and ${outside.length - 1} more ${outside.length === 2 ? 'day' : 'days'}` : ''}, outside of ${term.name}.`, at(o));
    }
  }
  const teaching = presentersOf(records);
  if (printed.some(s => (s.type === 'offerings' && s.show.bio) || s.type === 'presenters')) {
    for (const p of teaching) if (!p.bio.trim()) add('offerings', 'look', 'bio', p.name, 'Nothing is written about this presenter.', { kind: 'presenter', id: p.id });
  }
  const clashes = new Set<string>();
  for (const c of roomConflicts([...offerings], { statuses: ['published'] })) {
    const key = `${c.first.id}|${c.second.id}`;
    if (clashes.has(key)) continue;
    clashes.add(key);
    const v = records.venues.get(c.venueId);
    add('dates', 'fix', 'clash', `${named(c.first)}, and ${named(c.second)}`, `Both in ${v ? [v.name, v.room].filter(Boolean).join(', ') : 'the same room'} on ${printedDay(c.date)} at the same time.`, at(c.second));
  }
  if (printed.some(s => s.type === 'directions')) {
    for (const v of venuesUsed(records, true)) if (!v.directions?.trim()) add('contents', 'look', 'directions', [v.name, v.room].filter(Boolean).join(', '), 'Used this term, but there are no directions to it.', { kind: 'venue', id: v.id });
  }

  // ── Pictures and letters ───────────────────────────────────────────────────
  // A few without a picture were probably forgotten; if none has one, the school prints none.
  const bare = printed.some(s => s.type === 'offerings' && s.show.picture) ? offerings.filter(o => !pictureKey(pictureOf(o))) : [];
  if (bare.length * 2 <= offerings.length) for (const o of bare) add('pictures', 'look', 'none', named(o), 'Has no picture.', at(o));
  else if (bare.length < offerings.length) add('pictures', 'look', 'none', 'Offerings', `${bare.length} of ${offerings.length} have no picture.`);
  for (const o of offerings) {
    const key = pictureKey(pictureOf(o));
    if (!key) continue;
    if (unprintable.has(key)) add('pictures', 'fix', 'web', named(o), 'Its picture is on another website that does not let Schola copy it, so it cannot be printed. Download it there and upload it here.', at(o));
    else if (layout?.missingPictures.has(key)) add('pictures', 'fix', 'gone', named(o), 'Its picture cannot be found.', at(o));
  }
  if (layout) {
    const owner = new Map(offerings.flatMap(o => { const k = pictureKey(pictureOf(o)); return k ? [[k, o] as const] : []; }));
    const rough = new Map<string, number>();
    for (const m of layout.pages.flatMap(p => p.marks)) {
      if (m.kind !== 'picture') continue;
      const size = sizes.get(m.picture);
      if (size) { const s = printSharpness(m, size); if (s < ROUGH) rough.set(m.picture, Math.min(s, rough.get(m.picture) ?? s)); }
    }
    for (const [key, s] of rough) {
      const o = owner.get(key);
      add('pictures', 'look', 'rough', o ? named(o) : 'A picture', `Will look rough on paper: ${Math.round(s)} dots to an inch, where 200 look good. Use a larger picture if there is one.`, o ? at(o) : null);
    }
    for (const [text, letters] of lettersNotPrinted(layout.pages, input.missingLetters)) add('pictures', 'fix', 'letters', `“${text.length > 60 ? `${text.slice(0, 60)}…` : text}”`, `The typeface of the catalog does not have ${letters.map(l => `“${l}”`).join(', ')}.`);
  }
  for (const p of teaching) for (const run of parseRuns(p.name)) if (!run.text.trim()) add('offerings', 'fix', 'name', 'A presenter', 'Has no name.', { kind: 'presenter', id: p.id });
  return out;
}

function lettersNotPrinted(pages: readonly Page[], missing: CheckInput['missingLetters']): [string, string[]][] {
  const out = new Map<string, string[]>();
  for (const m of pages.flatMap(p => p.marks)) {
    if (m.kind !== 'text') continue;
    const gone = missing(m.text, m);
    const key = gone.join('');
    if (gone.length && !out.has(key)) out.set(key, [m.text, ...gone]);
  }
  return [...out.values()].map(([text, ...letters]) => [text, letters]);
}
