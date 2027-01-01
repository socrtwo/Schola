// @vitest-environment node
// The printed confirmation: what it says, and that the address stands where the window of the envelope is.
import { beforeAll, describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { byId, confirmationFacts, type MailRecords } from '../../src/core/mail/facts';
import { confirmationLetter, WINDOW } from '../../src/core/mail/letter';
import type { Page, TextMark } from '../../src/core/page/types';
import { loadTypefaces, measure } from '../../src/files/typefaces';
import { pagesToPdf } from '../../src/files/pagePdf';
import type { Offering, Person, Registration } from '../../src/core/model';
import { offering } from '../helpers/factories';
import { payment } from '../people-money/fixtures';
import { classes, registered, school, type School } from './helpers';

beforeAll(() => loadTypefaces(['serif']));

async function letter(s: School, p: Person, reg: Registration): Promise<Page[]> {
  const r: MailRecords = {
    settings: (await s.store.collection('settings').get('settings'))!, offerings: byId(await s.store.collection('offerings').list()),
    venues: byId(await s.store.collection('venues').list()), presenters: byId(await s.store.collection('presenters').list()),
  };
  const facts = confirmationFacts(reg, p, await s.store.collection('enrollments').list(), await s.store.collection('payments').list(), r)!;
  return confirmationLetter({ facts, person: p, settings: r.settings, date: '2026-09-01' }, measure);
}
const texts = (p: Page) => p.marks.filter((m): m is TextMark => m.kind === 'text');
const home = { firstName: 'Ana', lastName: 'Sample', building: 'Example House', unit: '12', street: '100 Example Avenue', city: 'Lakeside', state: 'OH', zip: '44101' };

describe('the confirmation letter', () => {
  it('has the address in the window of the envelope and nothing else near it', async () => {
    const s = await school({ signedBy: 'Robin Example, Registrar', confirmationNote: 'Use the *side* door.' });
    const { a, b } = await classes(s);
    const { person, reg } = await registered(s, { ...home }, [{ of: a }, { of: b }], { source: 'paper' });
    const pages = await letter(s, person, reg);
    if (process.env.LETTER_OUT) writeFileSync(process.env.LETTER_OUT, pagesToPdf(pages, new Map(), { title: 'Letter' }));
    expect(pages).toHaveLength(1);
    const all = texts(pages[0]);
    const inWindow = all.filter(m => m.y > 2.04 * 72 && m.y < 3.65 * 72);
    expect(inWindow.map(m => m.text)).toEqual(['Ana Sample', 'Example House 12', '100 Example Avenue', 'Lakeside, OH 44101']);
    for (const m of inWindow) {
      expect(m.y - m.size * 0.75).toBeGreaterThanOrEqual(2.5 * 72);
      expect(m.y + m.size * 0.22).toBeLessThanOrEqual(3.17 * 72 + 0.5);
      expect(m.x).toBeGreaterThanOrEqual(0.9 * 72);
      expect(m.x + measure(m.text, m)).toBeLessThanOrEqual(4.4 * 72);
    }
    const words = all.map(m => m.text).join(' ');
    for (const t of ['September 1, 2026', 'Dear Ana Sample,', 'received your registration form', 'ABC-234', 'Painting for Beginners', 'with Dr. Robin Example', '$125.00', 'Use the *side* door.', 'Robin Example, Registrar',
      'please cut here and send this part with it', 'Amount: $125.00', 'call (555)']) expect(words).toContain(t);
    expect(words).not.toContain('reply to this email');
  });

  it('has no slip for a check when everything is paid, and a smaller address when it is long', async () => {
    const s = await school();
    const { a } = await classes(s);
    const { person, reg } = await registered(s, { ...home, firstName: 'Maximiliane Alexandra', lastName: 'Sample-Exampleton of Lakeside County' }, [{ of: a }], { source: 'phone' });
    await s.store.collection('payments').insert(payment({ registrationId: reg.id }));
    const pages = await letter(s, person, reg);
    const words = texts(pages[0]).map(m => m.text).join(' ');
    expect(words).not.toContain('cut here');
    expect(words).toContain('Paid in full');
    for (const m of texts(pages[0]).filter(x => x.y > 180 && x.y < 232)) expect(measure(m.text, m)).toBeLessThanOrEqual(WINDOW.width + 0.01);
  });

  it('goes on to a second page that says whose it is', async () => {
    const s = await school();
    await classes(s);
    const list: Offering[] = [];
    for (let i = 0; i < 9; i += 1) list.push(await s.store.collection('offerings').insert(offering({ number: `3${i}`, title: `Class ${i}` })));
    const { person, reg } = await registered(s, home, list.map(of => ({ of })), { source: 'staff' });
    const pages = await letter(s, person, reg);
    expect(pages).toHaveLength(2);
    expect(texts(pages[1]).map(m => m.text)).toContain('Ana Sample, ABC-234, page 2 of 2');
    for (const p of pages) for (const m of texts(p)) { expect(m.y).toBeLessThan(792 - 25); expect(m.x + measure(m.text, m)).toBeLessThanOrEqual(612 - 72 + 0.5); }
    if (process.env.LETTER_OUT) writeFileSync(`${process.env.LETTER_OUT}.2.pdf`, pagesToPdf(pages, new Map(), { title: 'Letter' }));
  });
});
