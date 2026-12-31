/** The cover: what stands on it, moving things, the wizard's proposals, and saving when two people work on it. */
import { beforeAll, describe, expect, it } from 'vitest';
import { copyOf, coverProblems, filesOf, guidesOf, itemName, reordered, resized, snapped, withinPage } from '../../src/core/catalog/arrange';
import { changeCatalog, movedSection, withPart, withSection } from '../../src/core/catalog/change';
import { drawCover, fillTokens, fitText, tokenValues, type CoverRecords } from '../../src/core/catalog/cover';
import { newCatalog, newSection } from '../../src/core/catalog/sections';
import { codeItem, DEFAULT_EXTRA, DEFAULT_TITLE, hardToRead, LETTERINGS, PALETTES, paletteFrom, pictureItem, proposals, shapeItem, textItem, type Motif } from '../../src/core/catalog/templates';
import type { CoverDesign, TextSection } from '../../src/core/catalog/types';
import { termWords, wordCloud } from '../../src/core/catalog/wordCloud';
import { plainCover } from '../../src/core/catalog/whole';
import { ConflictError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import { newColors, recolored } from '../../src/core/catalog/recolor';
import { contrast, light, toHsl } from '../../src/core/page/color';
import { LETTER, type TextMark } from '../../src/core/page/types';
import { loadTypefaces, measure } from '../../src/files/typefaces';
import { fall, recordsOf, talk } from './records';

beforeAll(() => loadTypefaces());
const records: CoverRecords = { ...recordsOf([talk('a'), talk('b', { number: '202', title: 'Birds of the Valley' }), talk('c', { number: '203', title: 'Watercolor Painting' })]), registerUrl: 'https://www.example.org/#/register' };
const plan = (motif: Motif) => ({
  motif, palette: PALETTES[0], letters: LETTERINGS[0], picture: { attachmentId: 'f1' }, hasLogo: false, title: DEFAULT_TITLE, extra: DEFAULT_EXTRA, cloud: 'apple' as const, seed: 1,
});

describe('words filled in from the records', () => {
  it('fills them in, and leaves out lines that would be empty', () => {
    const v = tokenValues(records);
    expect(fillTokens('{school}\n{season} {year}', v)).toBe('Example Lifelong Learning\nFall 2026');
    expect(fillTokens('{tagline}\n{website}', v)).toBe('www.example.org');
    expect(fillTokens('{address} · {email}', v)).toBe('office@example.org');
    expect(fillTokens('{count} offerings, {nothing}', v)).toBe('3 offerings, {nothing}');
  });
  it('makes letters smaller until the words fit', () => {
    const t = textItem([0, 0, 200, 40], 'x', { size: 40 });
    const fit = fitText(t, 'Example Lifelong Learning', measure);
    expect(fit.size).toBeLessThan(40);
    expect(fit.height).toBeLessThanOrEqual(40.5);
    expect(fitText({ ...t, shrink: false }, 'Example Lifelong Learning', measure).size).toBe(40);
  });
});

describe('moving things on the page', () => {
  it('stays on the paper', () => {
    expect(withinPage({ x: -20, y: 780, w: 100, h: 50 })).toEqual({ x: 0, y: 742, w: 100, h: 50 });
    expect(withinPage({ x: 0, y: 0, w: 1, h: 5000 })).toMatchObject({ w: 8, h: 792 });
  });
  it('pulls edges and corners, keeping the shape when asked', () => {
    const b = { x: 100, y: 100, w: 200, h: 100 };
    expect(resized(b, 'e', 50, 99)).toEqual({ x: 100, y: 100, w: 250, h: 100 });
    expect(resized(b, 'nw', 20, 10)).toEqual({ x: 120, y: 110, w: 180, h: 90 });
    const kept = resized(b, 'se', 100, 0, true);
    expect(kept.w / kept.h).toBeCloseTo(2, 2);
    expect(kept.w).toBe(300);
    const wide = resized(b, 'se', 5000, 0, true);
    expect(wide.x + wide.w).toBeLessThanOrEqual(LETTER.w);
    expect(wide.w / wide.h).toBeCloseTo(2, 1);
  });
  it('keeps to the middle of the page and to its neighbours', () => {
    const { box, lines } = snapped({ x: 209, y: 50, w: 200, h: 40 }, guidesOf([]), 5);
    expect(box.x).toBe(206);
    expect(lines.x).toEqual([306]);
    expect(snapped({ x: 180, y: 200, w: 100, h: 40 }, guidesOf([{ x: 30, y: 197, w: 40, h: 40 }]), 5).box.y).toBe(197);
  });
  it('changes what lies in front, and copies', () => {
    const items = ['a', 'b', 'c'].map(id => ({ ...shapeItem([0, 0, 10, 10]), id }));
    const ids = (to: Parameters<typeof reordered>[2]) => reordered(items, 'b', to).map(i => i.id).join('');
    expect([ids('front'), ids('forward'), ids('backward'), ids('back')]).toEqual(['acb', 'acb', 'bac', 'bac']);
    const copy = copyOf(items[0]);
    expect(copy).toMatchObject({ x: 12, y: 12, locked: false });
    expect(copy.id).not.toBe('a');
    expect(itemName(textItem([0, 0, 1, 1], '  ')).length).toBeGreaterThan(0);
  });
});

describe('a cloud of words', () => {
  it('takes telling words, never overlaps, and looks the same each time', () => {
    const list = termWords(records.offerings);
    expect(list.map(w => w.toLowerCase())).toEqual(expect.arrayContaining(['canal', 'birds', 'valley', 'watercolor']));
    expect(list.map(w => w.toLowerCase())).not.toContain('of');
    const input = { words: ['History', 'Birds', 'Valley', 'Painting', 'Canal', 'Music', 'Health', 'Travel'], shape: 'circle' as const, w: 300, h: 300, colors: ['#1e3a5f'], face: 'narrow' as const, seed: 3 };
    const a = wordCloud(input, measure).filter((m): m is TextMark => m.kind === 'text');
    expect(wordCloud(input, measure)).toEqual(wordCloud(input, measure));
    expect(a.length).toBeGreaterThan(8);
    const boxes = a.map(m => { const w = measure(m.text, m); return m.angle ? { x: m.x - m.size * 0.7, y: m.y - w, w: m.size * 0.7, h: w } : { x: m.x, y: m.y - m.size * 0.7, w, h: m.size * 0.7 }; });
    boxes.forEach((p, i) => boxes.slice(i + 1).forEach(q => {
      const over = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x);
      const down = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y);
      expect(Math.min(over, down)).toBeLessThan(2);
    }));
    expect(wordCloud({ ...input, words: [] }, measure)).toEqual([]);
  });
});

describe('the wizard’s covers', () => {
  it.each(['words', 'picture', 'mosaic', 'plain'] as const)('offers different covers that can be read (%s)', motif => {
    const all = [...proposals(plan(motif), 'address', 0), ...proposals(plan(motif), 'address', 1)];
    expect(all).toHaveLength(12);
    for (const { design } of all) {
      expect(design.back).not.toBeNull();
      for (const page of [design.front, design.back!]) {
        expect(hardToRead(page)).toEqual([]);
        for (const i of page.items) { expect(i.x + i.w).toBeLessThanOrEqual(612.01); expect(i.y + i.h).toBeLessThanOrEqual(792.01); expect(Math.min(i.x, i.y)).toBeGreaterThanOrEqual(0); }
      }
      const text = drawCover(design.front, records, measure, new Map()).marks.flatMap(m => (m.kind === 'text' ? [m.text] : [])).join(' ');
      expect(text).toContain('Example');
      expect(text).toContain('2026');
    }
    expect(new Set(all.map(x => JSON.stringify(x.design.front.items.map(({ id: _id, ...i }) => i)))).size).toBeGreaterThan(6);
  });
  it('makes colors from any picture dark enough for white letters', () => {
    for (const c of ['#ffee00', '#808080', '#00ffcc', '#120000']) expect(contrast(paletteFrom(c).main, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });
  it('has a plain cover for a school that has made none', () => {
    const page = drawCover(plainCover(records, '#1e3a5f').front, records, measure, new Map());
    expect(page.marks.some(m => m.kind === 'text' && /Example/.test(m.text))).toBe(true);
  });
});

describe('new colors for a cover that is used again', () => {
  const every = (d: CoverDesign) => [d.front, d.back!].flatMap(p => [p.background, ...p.items.flatMap(i => (i.kind === 'text' || i.kind === 'code' ? [i.color] : i.kind === 'shape' ? [i.fill, i.stroke] : i.kind === 'words' ? i.colors : []))]).filter((c): c is string => !!c);
  it('keeps the brightness of every color, so that nothing becomes harder to read', () => {
    for (const motif of ['words', 'plain'] as const) for (const p of proposals(plan(motif), 'address', 0)) for (const to of PALETTES) {
      const next = recolored(p.design, to);
      const [a, b] = [every(p.design), every(next)];
      expect(b).toHaveLength(a.length);
      a.forEach((c, i) => expect(Math.abs(light(c) - light(b[i]))).toBeLessThan(0.02));
      expect([...hardToRead(next.front), ...hardToRead(next.back!)].map(t => t.id)).toEqual([...hardToRead(p.design.front), ...hardToRead(p.design.back!)].map(t => t.id));
    }
  });
  it('takes over the hues of the new colors, and leaves white, black, gray and pictures alone', () => {
    const green = PALETTES.find(p => p.name === 'Forest')!;
    const design: CoverDesign = {
      front: { background: '#ffffff', items: [
        shapeItem([0, 0, 612, 300], { fill: PALETTES[0].main }), textItem([0, 0, 200, 40], 'x', { color: PALETTES[0].accent }), textItem([0, 60, 200, 40], 'y', { color: '#16202c' }),
        shapeItem([0, 400, 100, 9], { fill: null, stroke: '#808080', strokeWidth: 1 }), pictureItem([0, 500, 90, 90], { attachmentId: 'f1' }),
      ] },
      back: null,
    };
    const map = newColors(design, green);
    const hue = (c: string) => toHsl(map.get(c)!)[0];
    expect(Math.abs(hue(PALETTES[0].main) - toHsl(green.main)[0])).toBeLessThan(4);
    expect(Math.abs(hue(PALETTES[0].accent) - toHsl(green.accent)[0])).toBeLessThan(4);
    for (const c of ['#ffffff', '#16202c', '#808080']) expect(map.has(c)).toBe(false);
    expect(recolored(design, green).front.items[4]).toEqual(design.front.items[4]);
  });
});

describe('what would look wrong on paper', () => {
  it('says so for empty words, pale letters, missing or small pictures and a QR code without an address', () => {
    const design: CoverDesign = {
      front: { background: '#ffffff', items: [
        textItem([50, 50, 300, 40], '{tagline}'), textItem([50, 100, 300, 40], 'Pale', { color: '#eeeeee' }), pictureItem([50, 200, 400, 300], { attachmentId: 'small' }), pictureItem([50, 520, 100, 100], { attachmentId: 'gone' }),
      ] },
      back: { background: '#ffffff', items: [codeItem([50, 50, 100, 100])] },
    };
    const found = coverProblems(design, { ...records, registerUrl: '' }, measure, new Map([['file:small', { w: 200, h: 150 }]])).map(p => `${p.side}: ${p.problem}`);
    expect(found.join('\n')).toMatch(/empty in Settings[\s\S]*Hard to read[\s\S]*too small[\s\S]*cannot be found[\s\S]*back: There is no web address/);
    expect([...filesOf(design)]).toEqual(['small', 'gone']);
  });
});

describe('several people at once', () => {
  const begin = async () => {
    const store = new MemoryStore();
    await store.open();
    const a = { ...(newSection('text', [], { heading: 'Welcome' }) as TextSection), body: 'Hello' };
    const b = { ...(newSection('text', [a], { heading: 'Refunds' }) as TextSection), body: 'Within a week' };
    const c = await store.collection('catalogs').insert(newCatalog(fall, [a, b]));
    return { store, a, b, id: c.id };
  };
  it('keeps both changes when they are about different sections', async () => {
    const { store, a, b, id } = await begin();
    await changeCatalog(store, id, l => withSection(l, a, { ...a, body: 'Hello all' }));
    await changeCatalog(store, id, l => withSection(l, b, { ...b, body: 'Within a month' }));
    const now = await store.collection('catalogs').get(id);
    expect(now!.sections.map(s => (s as TextSection).body)).toEqual(['Hello all', 'Within a month']);
  });
  it('saves nothing when somebody else changed the very same section, or the cover', async () => {
    const { store, a, id } = await begin();
    await changeCatalog(store, id, l => withSection(l, a, { ...a, body: 'Hello all' }));
    await expect(changeCatalog(store, id, l => withSection(l, a, { ...a, body: 'Good day' }))).rejects.toBeInstanceOf(ConflictError);
    const cover = plainCover(records, '#1e3a5f');
    await changeCatalog(store, id, l => withPart(l, 'cover', null, cover));
    await expect(changeCatalog(store, id, l => withPart(l, 'cover', null, cover))).rejects.toBeInstanceOf(ConflictError);
    expect(((await store.collection('catalogs').get(id))!.sections[0] as TextSection).body).toBe('Hello all');
  });
  it('tries again when another change came in between', async () => {
    const { store, a, b, id } = await begin();
    let first = true;
    const real = store.collection('catalogs').update;
    const catalogs = store.collection('catalogs');
    const watched = Object.assign(Object.create(Object.getPrototypeOf(catalogs)), catalogs, {
      update: async (...args: Parameters<typeof real>) => {
        if (first) { first = false; await changeCatalog(store, id, l => withSection(l, b, { ...b, body: 'Within a month' })); }
        return catalogs.update(...args);
      },
      get: catalogs.get.bind(catalogs),
    });
    const between = Object.assign(Object.create(store), { collection: () => watched }) as MemoryStore;
    const saved = await changeCatalog(between, id, l => withSection(l, a, { ...a, body: 'Hello all' }));
    expect(saved.sections.map(s => (s as TextSection).body)).toEqual(['Hello all', 'Within a month']);
  });
  it('moves sections within the list only', () => {
    const list = ['a', 'b'].map(id => ({ ...newSection('text', []), id }));
    expect(movedSection(list, 'b', -1).map(s => s.id)).toEqual(['b', 'a']);
    expect(movedSection(list, 'a', -1).map(s => s.id)).toEqual(['a', 'b']);
  });
});
