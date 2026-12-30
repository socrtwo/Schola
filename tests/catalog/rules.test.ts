/** What the catalog prints, what it points out, and who may change which part. */
import { beforeAll, describe, expect, it } from 'vitest';
import { changesAsText, changesSince } from '../../src/core/catalog/changes';
import { checkCatalog, oldTerms, wrongWeekdays } from '../../src/core/catalog/checks';
import { layoutCatalog, printedOffering, type CatalogRecords } from '../../src/core/catalog/layout';
import { limitsFor, withinKinds, withinPresenters, withinSections } from '../../src/core/catalog/limits';
import { DEFAULT_LOOK, newSection, offeringsLeftOut, readSections, sectionsAgain, standardSections } from '../../src/core/catalog/sections';
import type { CatalogSection, OfferingsSection, TextSection } from '../../src/core/catalog/types';
import { printedDates, printedTimes, printedWhen } from '../../src/core/catalog/when';
import { wholeCatalog } from '../../src/core/catalog/whole';
import { directoryRules } from '../../src/core/directory';
import { dayOffProblem, easterSunday, holidayOn, holidaysOf } from '../../src/core/holidays';
import type { Offering } from '../../src/core/model';
import { LETTER } from '../../src/core/page/types';
import { usedPictures } from '../../src/core/usedPictures';
import { loadTypefaces, measure, missingLetters } from '../../src/files/typefaces';
import { course, recordsOf, settings, talk } from './records';

const tools = { measure, sizes: new Map([['web:https://images.example.org/canal.jpg', { w: 1600, h: 900 }]]) };
beforeAll(() => loadTypefaces());

const many = [
  ...Array.from({ length: 14 }, (_, i) => talk(`t${i}`, { number: `${201 + i}`, title: `Evening talk ${i + 1}`, description: 'A look at how the valley changed. '.repeat(8) })),
  ...Array.from({ length: 6 }, (_, i) => course(`c${i}`, { number: `${101 + i}`, title: `Course ${i + 1}` })),
];
const standard = (records: CatalogRecords) => standardSections(records.settings, records.offerings);
const words = (records: CatalogRecords, sections: CatalogSection[], look = DEFAULT_LOOK) =>
  layoutCatalog({ look, sections }, records, tools).pages.map(p => p.marks.flatMap(m => (m.kind === 'text' ? [m.text] : [])).join(' ').replace(/\s+/g, ' '));

describe('dates as a catalog prints them', () => {
  it('writes times and dates in short', () => {
    expect(printedTimes('10:00', '11:30')).toBe('10:00–11:30 am');
    expect(printedTimes('11:00', '13:00')).toBe('11:00 am–1:00 pm');
    expect(printedDates(['2026-09-08', '2026-09-15', '2026-10-06'])).toBe('September 8, 15; October 6');
    expect(printedWhen({ kind: 'single', date: '2026-09-10', start: '10:00', end: '12:00' }).line).toContain('Thursday, September 10');
    expect(printedWhen({ kind: 'tba' }).line).toMatch(/announced/i);
  });
});

describe('the pages', () => {
  it('starts with sections a school needs, and offerings in the right one', () => {
    const records = recordsOf(many);
    const s = standard(records);
    expect(s.map(x => x.type)).toEqual(expect.arrayContaining(['title', 'contents', 'offerings', 'directions', 'form']));
    const [events, classes] = s.filter((x): x is OfferingsSection => x.type === 'offerings');
    expect(events.kinds).toEqual(['lecture']);
    expect(classes.kinds).toEqual(['course']);
    expect(offeringsLeftOut(s, records.settings.offeringKinds, records.offerings)).toEqual([]);
  });

  it('prints the same event on two evenings once, with both numbers', () => {
    const play = { title: 'Play readers', description: 'Scenes from comedies.', feeCents: 200 };
    const at = (date: string) => ({ schedule: { kind: 'single' as const, date, start: '19:30', end: null } });
    const two = [talk('a', { number: '124', ...play, ...at('2026-11-30') }), talk('b', { number: '125', ...play, ...at('2026-12-03') }), talk('c', { number: '126', ...play, feeCents: 500, ...at('2026-12-07') })];
    const records = recordsOf(two);
    const text = words(records, standard(records)).join(' ');
    expect(text).toContain('124/125');
    expect(text).toContain('Monday, November 30; Thursday, December 3, 7:30 pm');
    expect(text.split('Scenes from comedies.')).toHaveLength(3);
    const out = layoutCatalog({ look: DEFAULT_LOOK, sections: standard(records) }, records, tools);
    expect(out.offeringPages.get('a')).toBe(out.offeringPages.get('b'));
    expect(out.offeringPages.size).toBe(3);
  });

  it('puts the number of events of this term into the line that ticks them all', () => {
    const s = settings();
    const directory = { ...directoryRules(s), enabled: true, passes: [{ id: 'x', number: '001', title: 'All evening talks (7)', kinds: ['lecture'] }] };
    const two = [talk('a', { number: '124' }), talk('b', { number: '126', title: 'Another talk' })];
    const records = recordsOf(two, { ...s, directory });
    const text = words(records, standard(records)).join(' ');
    expect(text).toContain('All evening talks (2)');
    expect(text).not.toContain('(7)');
  });

  it('prints and checks a textbook without asking for dates, a room or a presenter', () => {
    const book = course('b', { number: '153', title: 'Great Books textbook', schedule: { kind: 'tba', never: true }, venueId: null, presenterIds: [] });
    const records = recordsOf([book]);
    const text = words(records, standard(records)).join(' ');
    expect(text).toContain('Great Books textbook');
    expect(text).not.toMatch(/announced/i);
    const found = checkCatalog({ sections: standard(records), records, all: [book], daysOff: [], layout: null, sizes: new Map(), unprintable: new Set(), missingLetters });
    expect(found.filter(f => /Without/.test(f.problem))).toEqual([]);
  });

  it('keeps everything on the paper, prints each offering once, and numbers the contents rightly', () => {
    const records = recordsOf(many);
    const sections = standard(records);
    const out = layoutCatalog({ look: DEFAULT_LOOK, sections }, records, tools);
    expect(out.offeringPages.size).toBe(many.length);
    for (const p of out.pages) for (const m of p.marks) if (m.kind === 'text' && !m.angle) {
      expect(m.x).toBeGreaterThanOrEqual(0);
      expect(m.x + measure(m.text.trimEnd(), m)).toBeLessThanOrEqual(LETTER.w + 0.5);
      expect(m.y).toBeLessThanOrEqual(LETTER.h);
    }
    const pages = words(records, sections);
    const contents = pages.find(t => t.startsWith('Contents'))!;
    for (const s of out.sections) {
      if (['title', 'contents'].includes(s.type)) continue;
      expect(contents).toContain(out.numbers[s.first]);
    }
    const first = out.offeringPages.get('t0')!;
    expect(pages[first]).toContain('Evening talk 1');
    expect(out.numbers[first]).toBe('1');
  });

  it('never prints what is switched off, and needs more pages for larger letters', () => {
    const records = recordsOf(many);
    const sections = standard(records).map(s => (s.type === 'directions' ? { ...s, include: false } : s));
    const small = words(records, sections);
    expect(small.join(' ')).not.toContain('Take the stairs on the left.');
    expect(words(records, sections, { ...DEFAULT_LOOK, size: 18 }).length).toBeGreaterThan(small.length);
  });

  it('puts the back cover on the back of a sheet', () => {
    const records = recordsOf(many.slice(0, 3));
    const page = { background: '#ffffff', items: [] };
    for (const n of [1, 2]) {
      const text = { ...(newSection('text', [], { heading: 'Welcome' }) as TextSection), body: 'Hello.' };
      const sections = Array.from({ length: n }, (_, i) => ({ ...text, id: `${i}`, key: `w${i}` }));
      const whole = wholeCatalog({ look: DEFAULT_LOOK, sections, cover: { front: page, back: page } }, records, '', tools, true);
      expect(whole.kinds[0]).toBe('front');
      expect(whole.kinds[whole.kinds.length - 1]).toBe('back');
      expect(whole.pages.length % 2).toBe(0);
      expect(whole.pages[whole.offset]).toBe(whole.layout.pages[0]);
    }
    const screen = wholeCatalog({ look: DEFAULT_LOOK, sections: [], cover: null }, records, '', tools, false);
    expect(screen.kinds.includes('empty')).toBe(false);
  });

  it('takes the sections of an earlier catalog to be read again, and survives sections it cannot read', () => {
    const before = [{ ...(newSection('text', [], { heading: 'Refunds' }) as TextSection), body: 'Within a week.', checked: { byName: 'A. Example', on: '2026-01-01' } }];
    const [again] = sectionsAgain(before, settings()) as TextSection[];
    expect(again).toMatchObject({ key: before[0].key, body: 'Within a week.', checked: null });
    expect(again.id).not.toBe(before[0].id);
    expect(readSections([null, { type: 'hologram' }, { type: 'text', heading: 7 }])).toMatchObject([{ type: 'text', heading: '', body: '' }]);
    expect(readSections('nonsense')).toEqual([]);
  });
});

describe('things to check', () => {
  const check = (offerings: Offering[], over: Partial<Parameters<typeof checkCatalog>[0]> = {}) => {
    const records = recordsOf(offerings.filter(o => o.status === 'published'));
    const sections = standard(records);
    return checkCatalog({
      sections, records, all: offerings, daysOff: [], layout: layoutCatalog({ look: DEFAULT_LOOK, sections }, records, tools),
      sizes: tools.sizes, unprintable: new Set(), missingLetters, ...over,
    }).map(c => `${c.level} ${c.what}: ${c.problem}`).join('\n');
  };

  it('finds weekdays that do not fit the date, and years from an older catalog', () => {
    expect(wrongWeekdays('Come on Monday, September 10 and Friday, September 11.', 2026)).toEqual(['“Monday, September 10” is a Thursday in 2026']);
    expect(wrongWeekdays('Thursday, September 10', 2026)).toEqual([]);
    expect(oldTerms('As in Fall 2025, and again in Fall 2026', 2026)).toEqual(['Fall 2025']);
  });

  it('points out gaps, numbers used twice, rooms taken twice, holidays and drafts', () => {
    const found = check([
      talk('a', { number: '201' }), talk('b', { number: '201', title: 'Birds', presenterIds: [], description: '' }),
      talk('c', { number: '205', title: 'Fair', schedule: { kind: 'single', date: '2026-09-07', start: '10:00', end: '12:00' } }), talk('d', { number: '206', title: 'Later', status: 'draft' }),
    ]);
    expect(found).toMatch(/fix 201 Birds: Without the presenter and the text\./);
    expect(found).toMatch(/Used for “History of the Canal” and for “Birds”/);
    expect(found).toMatch(/Both in Main Library, Room 2 on Thursday, September 10 at the same time/);
    expect(found).toMatch(/look 205 Fair: Meets on Monday, September 7: Labor Day\./);
    expect(found).toMatch(/look 206 Later: Still a draft/);
  });

  it('points out subjects planned for other days, the school’s own days off, and letters that cannot be printed', () => {
    const o = course('x', { title: 'Tea in 漢 China', topics: [{ date: '2026-09-09', title: 'Green tea', text: '' }] } as Partial<Offering>);
    const found = check([o], { daysOff: [{ id: 'd', name: 'Fall break', from: '2026-09-21', to: '2026-09-25' }] });
    expect(found).toMatch(/“Green tea” is planned for .*Sep.* 9.*, on which it does not meet/);
    expect(found).toMatch(/fix 101 .*: Meets on Tuesday, September 22: Fall break\./);
    expect(found).toMatch(/does not have “漢”/);
  });

  it('says nothing about a catalog that is in order', () => {
    expect(check([talk('a')])).toBe('');
  });

  it('names the few offerings without a picture, but only counts them when most have none', () => {
    const imageUrl = 'https://images.example.org/canal.jpg';
    const other = (id: string, n: number, over: Partial<Offering> = {}) => talk(id, { number: `${n}`, title: `Talk ${n}`, schedule: { kind: 'single', date: `2026-09-${n - 187}`, start: '10:00', end: '12:00' }, ...over });
    expect(check([talk('a', { imageUrl }), other('b', 202)])).toBe('look 202 Talk 202: Has no picture.');
    expect(check([talk('a', { imageUrl }), other('b', 202), other('c', 203)])).toBe('look Offerings: 2 of 3 have no picture.');
  });
});

describe('changes since printing', () => {
  it('lists new, cancelled and changed offerings with what was printed', () => {
    const records = recordsOf([]);
    const before = [talk('a'), talk('b', { number: '202', title: 'Birds' }), talk('c', { number: '203', title: 'Maps' })];
    const printed = { on: '2026-08-01', byName: 'A. Example', pages: 8, attachmentId: null, onWebsite: false, offerings: before.map(o => printedOffering(o, records)) };
    expect(changesSince(printed, before, records)).toEqual([]);
    const now = [
      talk('a', { schedule: { kind: 'single', date: '2026-09-17', start: '10:00', end: '12:00' }, feeCents: 2000 }), talk('b', { number: '202', title: 'Birds', status: 'cancelled' }),
      talk('c', { number: '203', title: 'Maps' }), talk('n', { number: '209', title: 'Bees' }),
    ];
    const changes = changesSince(printed, now, records);
    expect(changes.map(c => [c.number, c.kind])).toEqual([['201', 'changed'], ['202', 'cancelled'], ['209', 'new']]);
    expect(changes[0].lines.join(' ')).toMatch(/September 17.*printed: .*September 10.*Price: \$20 \(printed: \$15\)/);
    expect(changesAsText(changes)).toContain('202 Birds\n  Cancelled.');
  });
});

describe('limits of a catalog editor', () => {
  const limits = { kinds: ['lecture'], sections: ['directions'] };
  it('counts for catalog editors only, unless another role gives the right as well', () => {
    expect(limitsFor({ roles: ['catalog-editor'], catalogLimits: limits })).toEqual(limits);
    expect(limitsFor({ roles: ['catalog-editor', 'admin'], catalogLimits: limits })).toBeNull();
    expect(limitsFor({ roles: ['catalog-editor'], catalogLimits: null })).toBeNull();
  });
  it('covers kinds, sections and the presenters of those kinds', () => {
    expect(withinKinds(limits, { kind: 'lecture' })).toBe(true);
    expect(withinKinds(limits, { kind: 'course' })).toBe(false);
    expect(withinSections(limits, { key: 'form' })).toBe(false);
    expect(withinPresenters(limits, 'p1', [talk('a')])).toBe(true);
    expect(withinPresenters(limits, 'p1', [course('a')])).toBe(false);
    expect(withinPresenters(null, 'p1', [])).toBe(true);
  });
});

describe('holidays', () => {
  it('knows the moving ones', () => {
    expect([2024, 2025, 2026, 2027].map(easterSunday)).toEqual(['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28']);
    const names = new Map(holidaysOf(2027).map(h => [h.name, h.date]));
    expect(names.get('Good Friday')).toBe('2027-03-26');
    expect(names.get('Thanksgiving Day')).toBe('2027-11-25');
    expect(names.get('Memorial Day')).toBe('2027-05-31');
    expect(names.get('Rosh Hashanah')).toBe('2027-10-02');
    expect(names.get('the first day of Passover')).toBe('2027-04-22');
  });
  it('puts the school’s own days off first', () => {
    const own = [{ id: 'a', name: 'Spring break', from: '2027-03-22', to: '2027-03-26' }];
    expect(holidayOn('2027-03-26', own)).toMatchObject({ name: 'Spring break', kind: 'school' });
    expect(holidayOn('2027-03-29', own)).toBeNull();
    expect(dayOffProblem({ name: 'Break', from: '2027-03-22', to: '2027-03-20' })).toMatch(/before the first/);
  });
});

describe('pictures used before', () => {
  it('lists each picture once with everything that shows it, and no unsafe address', () => {
    const list = usedPictures({
      offerings: [{ title: 'Canal', imageUrl: 'https://images.example.org/canal.jpg', imageCredit: 'A. Example' }, { title: 'Again', imageUrl: 'https://images.example.org/canal.jpg' }, { title: 'Bad', imageUrl: 'javascript:alert(1)' }],
      presenters: [{ name: 'Robin', photoAttachmentId: 'f1' }],
    });
    expect(list.map(p => [p.key, p.usedFor, p.credit])).toEqual([['web:https://images.example.org/canal.jpg', ['Canal', 'Again'], 'A. Example'], ['file:f1', ['Robin'], '']]);
  });
});
