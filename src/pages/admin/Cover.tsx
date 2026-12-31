/**
 * The cover of the catalog (#/admin/cover): begun with the wizard, with last
 * term's cover or from nothing, and then changed by hand. Words in curly
 * brackets come from the records, so that a cover can be used again.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Circle, Download, Grid3X3, ImagePlus, Lock, Palette, QrCode, Redo2, Shapes, Sparkles, Square, Trash2, Type, Undo2, WholeWord } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { recordAudit } from '../../core/audit';
import { copyOf, coverProblems, filesOf, itemName, reordered } from '../../core/catalog/arrange';
import { changeCatalog, withPart } from '../../core/catalog/change';
import { coverPictures, drawCover, type CoverRecords } from '../../core/catalog/cover';
import { recolored } from '../../core/catalog/recolor';
import { catalogIdFor, DEFAULT_LOOK, newCatalog } from '../../core/catalog/sections';
import { backCover, codeItem, LETTERINGS, mosaicItem, PALETTES, paletteFrom, pictureItem, shapeItem, textItem, wordsItem } from '../../core/catalog/templates';
import type { CoverDesign, CoverItem, CoverPage as Side } from '../../core/catalog/types';
import { plainCover } from '../../core/catalog/whole';
import { canonicalJson } from '../../core/backup';
import { describeError } from '../../core/errors';
import type { Catalog } from '../../core/model';
import { TYPEFACES, type PictureRef } from '../../core/page/types';
import { dropFile, storeFile } from '../../core/pictures';
import { useAuth, useStore } from '../../core/react';
import { termsByTime } from '../../core/termOrder';
import { fileSlug } from '../../core/text';
import { measure } from '../../files/typefaces';
import { ColorField, ConfirmDialog, Notice, PageHeader, useToast } from '../../ui';
import { PDF_TYPE, useSaveFile } from '../../ui/download';
import { usePictures } from '../../ui/usePictures';
import { useTypefaces } from '../../ui/useTypefaces';
import { useCatalogRecords } from './catalog/data';
import { CoverCanvas } from './cover/CoverCanvas';
import { CoverWizard } from './cover/CoverWizard';
import { ItemPanel } from './cover/ItemPanel';
import { NewColors } from './cover/NewColors';
import { useDraft } from './cover/useDraft';
import { LoadError, TERM_NONE, TermSelect } from './reports/shared';
import { useSaveWithConflict } from './settings/saving';

type SideName = 'front' | 'back';
const NO_FACES = [...TYPEFACES];

export default function CoverPage() {
  const store = useStore();
  const { user } = useAuth();
  const toast = useToast();
  const save = useSaveWithConflict();
  const saveFile = useSaveFile();
  const [params, setParams] = useSearchParams();
  const [choice, setChoice] = useState<string | null>(params.get('term'));
  const data = useCatalogRecords(choice);
  const { catalog, records: all, registerUrl, termId, termKey } = data;
  const records: CoverRecords | null = useMemo(() => (all ? { settings: all.settings, term: all.term, offerings: all.offerings, registerUrl } : null), [all, registerUrl]);
  const letters = useTypefaces(NO_FACES);

  const id = catalogIdFor(termId);
  const tools = useDraft(store, `${user?.userId ?? ''}|${id}`);
  const { draft } = tools;
  const [side, setSide] = useState<SideName>('front');
  const [selected, setSelected] = useState<string | null>(null);
  const [writing, setWriting] = useState(0);
  const [wizard, setWizard] = useState(false);
  const [asking, setAsking] = useState<'discard' | 'back' | null>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const pickNew = useRef<HTMLInputElement>(null);

  const stored = catalog?.cover ?? null;
  const locked = catalog?.status === 'final';
  // The cover that is kept is opened as it is; only a changed one is a draft with something to save.
  const design = draft?.design ?? stored;
  const dirty = !!draft && draft.design !== draft.before;
  const page: Side | null = design ? design[side] : null;
  const item = page?.items.find(i => i.id === selected) ?? null;
  const color = catalog?.look.color ?? DEFAULT_LOOK.color;
  const keys = useMemo(() => (design && records ? coverPictures(design, records) : []), [design, records]);
  const pictures = usePictures(keys);
  const problems = useMemo(() => (design && records && letters.ready && !pictures.loading ? coverProblems(design, records, measure, pictures.sizes) : []), [design, records, letters.ready, pictures.loading, pictures.sizes]);
  const colors = useMemo(() => {
    const items = design ? [...design.front.items, ...(design.back?.items ?? [])] : [];
    const list = items.flatMap(i => (i.kind === 'text' || i.kind === 'code' ? [i.color] : i.kind === 'shape' ? [i.fill, i.stroke] : i.kind === 'words' ? i.colors : []));
    return [...new Set([...list, color, '#16202c', '#ffffff'].filter((c): c is string => !!c))].slice(0, 12);
  }, [design, color]);

  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);

  // Somebody else saved another cover while nothing was changed here: show theirs.
  useEffect(() => {
    if (draft && !dirty && stored && canonicalJson(stored) !== canonicalJson(draft.before)) tools.end();
  }, [stored]);

  const pick = (key: string) => { setChoice(key); setSelected(null); setSide('front'); setConflict(false); setParams(key === TERM_NONE ? {} : { term: key }, { replace: true }); };
  /** Every change goes through here: the first one begins a draft. */
  const change = (make: (d: CoverDesign) => CoverDesign, by: string | null = null) => {
    if (locked) return;
    if (!draft && stored) tools.begin(stored, stored);
    tools.change(make, by);
  };
  const changeSide = (make: (s: Side) => Side, by: string | null = null) => change(d => (d[side] ? { ...d, [side]: make(d[side]!) } : d), by);
  const patch = (itemId: string, p: Partial<CoverItem>, by: string | null) => changeSide(s => ({ ...s, items: s.items.map(i => (i.id === itemId ? { ...i, ...p } as CoverItem : i)) }), by);
  const remove = (itemId: string) => { changeSide(s => ({ ...s, items: s.items.filter(i => i.id !== itemId) })); setSelected(null); };
  const add = (made: CoverItem) => { changeSide(s => ({ ...s, items: [...s.items, made] })); setSelected(made.id); };
  /** Takes a whole new cover, as a step that can be undone. */
  const take = (next: CoverDesign) => {
    if (draft || stored) change(() => next); else { tools.begin(next, null); }
    setSide('front');
    setSelected(null);
  };

  const upload = async (file: File): Promise<PictureRef | null> => {
    setUploading(true);
    try {
      const { preparePicture } = await import('../../files/pictures');
      const { blob } = await preparePicture(file);
      const name = `${file.name.replace(/\.[^.]*$/, '') || 'picture'}.${blob.type === 'image/png' ? 'png' : 'jpg'}`;
      const kept = await storeFile(store, blob, { name, purpose: 'catalog' });
      tools.addFile(kept.id);
      return { attachmentId: kept.id };
    } catch (err) {
      toast.error(describeError(err));
      return null;
    } finally { setUploading(false); }
  };

  const keep = async (over = false) => {
    if (!draft || !all || busy) return;
    setBusy(true);
    const { design: mine, before } = draft;
    const chosen = tools.files();
    const r = await save<Catalog>(() => (catalog
      ? changeCatalog(store, catalog.id, latest => (over ? { cover: mine } : withPart(latest, 'cover', before, mine)))
      : store.collection('catalogs').insert({ ...newCatalog(all.term, []), cover: mine })), 'The cover is saved.');
    setBusy(false);
    setConflict(r.conflict);
    if (!r.ok) return;
    // Pictures nobody shows any more, from the cover before or chosen on the way to this one.
    const used = filesOf(mine);
    const gone = [...new Set([...filesOf(before), ...chosen])].filter(f => !used.has(f));
    tools.saved(mine, gone);
    for (const f of gone) await dropFile(store, f);
    await recordAudit(store, user, { action: before ? 'update' : 'create', collection: 'catalogs', recordId: id, summary: `${before ? 'Changed' : 'Made'} the cover of the ${r.value?.name ?? 'catalog'}.` });
  };
  const discard = async () => {
    setAsking(null);
    setConflict(false);
    setSelected(null);
    const files = tools.files();
    tools.end();
    for (const f of files) await dropFile(store, f);
  };
  const pdf = async () => {
    if (!design || !records) return;
    setBusy(true);
    try {
      const [{ pagesToPdf }, { picturesForPdf }] = await Promise.all([import('../../files/pagePdf'), import('../../files/pictures')]);
      const sizes = new Map([...pictures.shown].filter(([, p]) => p.printable));
      const pages = [design.front, ...(design.back ? [design.back] : [])].map(s => drawCover(s, records, measure, sizes));
      const title = `Cover of the ${catalog?.name ?? (records.term ? `${records.term.name} catalog` : 'catalog')}`;
      await saveFile(`${fileSlug(title, 'cover')}.pdf`, pagesToPdf(pages, await picturesForPdf(pages, pictures.shown), { title, author: records.settings.org.name }), PDF_TYPE);
    } catch (err) { toast.error(`The PDF could not be made: ${describeError(err)}`); }
    setBusy(false);
  };

  const earlier = termsByTime(data.terms).flatMap(t => { const c = data.catalogs.find(x => x.termId === t.id && x.id !== id && x.cover); return c ? [c] : []; });
  const palette = color === PALETTES[0].main ? PALETTES[0] : paletteFrom(color);
  const adders: { label: string; icon: typeof Type; make: () => CoverItem }[] = [
    { label: 'Text', icon: Type, make: () => textItem([156, 360, 300, 60], 'Write here', { color: palette.dark, size: 28 }) },
    { label: 'Colored box', icon: Square, make: () => shapeItem([156, 340, 300, 110], { fill: palette.main }) },
    { label: 'Circle', icon: Circle, make: () => shapeItem([226, 316, 160, 160], { shape: 'ellipse', fill: palette.accent }) },
    { label: 'Logo', icon: Shapes, make: () => pictureItem([231, 321, 150, 150], null) },
    { label: 'Cloud of words', icon: WholeWord, make: () => wordsItem([116, 206, 380, 380], { colors: [palette.main, palette.accent, palette.dark] }) },
    { label: 'Many pictures', icon: Grid3X3, make: () => mosaicItem([72, 246, 468, 300]) },
    { label: 'QR code', icon: QrCode, make: () => codeItem([246, 336, 120, 120]) },
  ];

  return (
    <div className="space-y-6" onKeyDown={e => {
      if (!(e.ctrlKey || e.metaKey) || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const key = e.key.toLowerCase();
      if (key === 'z') { e.preventDefault(); if (e.shiftKey) tools.redo(); else tools.undo(); }
      if (key === 'y') { e.preventDefault(); tools.redo(); }
    }}>
      <PageHeader title="Catalog cover" description="The front and the back of the catalog. Choose something on the page to move or change it."
        actions={<Link className="btn-secondary" to={`/admin/catalog${termId ? `?term=${termId}` : ''}`}><BookOpen className="w-5 h-5" aria-hidden="true" />Catalog</Link>} />
      {data.error && <LoadError what="the cover" error={data.error} />}
      <div className="max-w-md"><TermSelect terms={data.terms} value={termKey} onChange={pick} showNone={data.offerings.some(o => o.termId === null)} /></div>

      {letters.error ? <Notice tone="danger" title="The cover cannot be shown" action={<button type="button" className="btn-secondary" onClick={letters.retry}>Try again</button>}>{letters.error}</Notice>
        : data.loading || !letters.ready ? <p role="status" className="text-base text-gray-800">Loading the cover…</p>
        : !records ? null
        : !design ? (
          <div className="card space-y-4 max-w-3xl">
            <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2"><Palette className="w-6 h-6" aria-hidden="true" />{records.term ? `There is no cover for ${records.term.name} yet` : 'There is no cover yet'}</h2>
            <p className="text-base text-gray-800">Until there is one, the catalog has a plain cover with the school’s name, its logo and the term.</p>
            <div className="flex flex-wrap gap-3">
              <button type="button" className="btn-primary" disabled={locked} onClick={() => setWizard(true)}><Sparkles className="w-5 h-5" aria-hidden="true" />Begin with the cover wizard</button>
              <button type="button" className="btn-secondary" disabled={locked} onClick={() => take(plainCover(records, color))}>Begin with the plain cover</button>
              {earlier.slice(0, 3).map(c => <button key={c.id} type="button" className="btn-secondary" disabled={locked} onClick={() => take(c.cover!)}>Take the cover of the {c.name}</button>)}
            </div>
            {locked && <p className="text-base text-gray-800">This catalog is finished. Open it again on the catalog page to make a cover for it.</p>}
          </div>
        ) : (
          <>
            {locked && <Notice title="This catalog is finished">Its cover cannot be changed by accident. Open the catalog again on the catalog page, under “Print and finish”.</Notice>}
            {conflict && (
              <Notice tone="danger" title="Somebody else has changed this cover in the meantime. Nothing was saved." action={<>
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => void keep(true)}>Keep mine instead of theirs</button>
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => void discard()}>Take theirs, and lose mine</button>
              </>}>Save yours as a PDF first if you want to compare them.</Notice>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {!locked && <button type="button" className="btn-primary" disabled={!dirty || busy || uploading} onClick={() => void keep()}>{busy ? 'One moment…' : dirty ? 'Save the cover' : 'Saved'}</button>}
              {!locked && <button type="button" className="btn-secondary" disabled={!draft?.past.length} onClick={tools.undo}><Undo2 className="w-5 h-5" aria-hidden="true" />Undo</button>}
              {!locked && <button type="button" className="btn-secondary" disabled={!draft?.future.length} onClick={tools.redo}><Redo2 className="w-5 h-5" aria-hidden="true" />Redo</button>}
              {!locked && <button type="button" className="btn-secondary" onClick={() => setWizard(true)}><Sparkles className="w-5 h-5" aria-hidden="true" />Cover wizard</button>}
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => void pdf()}><Download className="w-5 h-5" aria-hidden="true" />Save as a PDF</button>
              {dirty && <button type="button" className="btn-ghost text-red-800" onClick={() => setAsking('discard')}>Throw my changes away</button>}
            </div>
            {dirty && <p role="status" className="text-base text-amber-900">Not saved yet.</p>}

            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Side of the cover">
              {(['front', 'back'] as const).map(s => (
                <button key={s} type="button" aria-pressed={side === s} className={side === s ? 'btn-primary' : 'btn-secondary'} disabled={s === 'back' && !design.back && locked}
                  onClick={() => { if (s === 'back' && !design.back) change(d => ({ ...d, back: backCover('address', { palette, letters: LETTERINGS[0], hasLogo: !!records.settings.org.logoAttachmentId }) })); setSide(s); setSelected(null); }}>
                  {s === 'front' ? 'Front cover' : design.back ? 'Back cover' : 'Add a back cover'}
                </button>
              ))}
              {side === 'back' && design.back && !locked && <button type="button" className="btn-ghost text-red-800" onClick={() => setAsking('back')}><Trash2 className="w-5 h-5" aria-hidden="true" />Remove the back cover</button>}
            </div>

            {page && (
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] items-start">
                <div className="lg:sticky lg:top-4 max-w-[46rem]">
                  <div className="border border-gray-400 shadow">
                    <CoverCanvas page={page} records={records} sizes={pictures.sizes} pictures={pictures.shown} selected={selected} onSelect={setSelected} readOnly={locked} label={side === 'front' ? 'Front cover' : 'Back cover'}
                      onPlace={(i, box, by) => patch(i, box, by)} onRemove={remove} onOpen={() => setWriting(n => n + 1)} />
                  </div>
                </div>
                <div className="space-y-6">
                  {!locked && (
                    <section aria-label="Add something" className="card space-y-3">
                      <h2 className="text-lg font-bold text-gray-900">Add</h2>
                      <div className="flex flex-wrap gap-2">
                        {store.blobs && <button type="button" className="btn-ghost" disabled={uploading} onClick={() => pickNew.current?.click()}><ImagePlus className="w-5 h-5" aria-hidden="true" />{uploading ? 'Preparing…' : 'Picture'}</button>}
                        {adders.map(a => <button key={a.label} type="button" className="btn-ghost" onClick={() => add(a.make())}><a.icon className="w-5 h-5" aria-hidden="true" />{a.label}</button>)}
                      </div>
                      <input ref={pickNew} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label="Choose a picture for the cover"
                        onChange={async e => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (!f) return;
                          if (!draft && stored) tools.begin(stored, stored);
                          const ref = await upload(f);
                          if (ref) add(pictureItem([106, 246, 400, 300], ref));
                        }} />
                    </section>
                  )}
                  {item && !locked && (
                    <section aria-label="What is chosen" className="card space-y-3">
                      <h2 className="text-lg font-bold text-gray-900">{itemName(item)}</h2>
                      <ItemPanel key={item.id} item={item} colors={colors} records={records} writing={writing} canUpload={!!store.blobs} uploading={uploading} onUpload={upload}
                        onChange={(p, by) => patch(item.id, p, by)} onRemove={() => remove(item.id)}
                        onOrder={to => changeSide(s => ({ ...s, items: reordered(s.items, item.id, to) }))}
                        onCopy={() => add(copyOf(item))} />
                    </section>
                  )}
                  <section aria-label="On this page" className="card space-y-3">
                    <h2 className="text-lg font-bold text-gray-900">On this page, from front to back</h2>
                    <ul className="space-y-1">
                      {[...page.items].reverse().map(i => (
                        <li key={i.id}>
                          <button type="button" aria-pressed={i.id === selected} onClick={() => setSelected(i.id === selected ? null : i.id)}
                            className={`w-full min-h-[44px] rounded-lg border px-3 py-2 text-left text-base ${i.id === selected ? 'border-blue-700 bg-blue-50 font-semibold' : 'border-gray-300'}`}>
                            {itemName(i)}{i.locked && <Lock className="inline w-4 h-4 ml-2" aria-label="Held in place" />}
                          </button>
                        </li>
                      ))}
                    </ul>
                    {!locked && <ColorField label="Color of the paper" value={page.background} choices={colors} onChange={background => changeSide(s => ({ ...s, background }), `background:${side}`)} />}
                  </section>
                  {!locked && <NewColors choices={[...(PALETTES.some(p => p.main === color) ? [] : [paletteFrom(color, 'The catalog’s color')]), ...PALETTES]} onChoose={p => change(d => recolored(d, p))} />}
                  {problems.length > 0 && (
                    <section aria-label="To look at" className="card space-y-2">
                      <h2 className="text-lg font-bold text-gray-900">To look at ({problems.length})</h2>
                      <ul className="space-y-1">
                        {problems.map(p => {
                          const i = design[p.side]?.items.find(x => x.id === p.id);
                          return (
                            <li key={p.key}><button type="button" className="w-full min-h-[44px] rounded-lg border border-amber-700 bg-amber-50 px-3 py-2 text-left text-base" onClick={() => { setSide(p.side); setSelected(p.id); }}>
                              {i && <strong>{p.side === 'back' ? 'Back cover, ' : ''}{itemName(i)}: </strong>}{p.problem}
                            </button></li>
                          );
                        })}
                      </ul>
                    </section>
                  )}
                </div>
              </div>
            )}
          </>
        )}

      {wizard && records && letters.ready && (
        <CoverWizard records={records} color={color} canUpload={!!store.blobs} uploading={uploading} onUpload={upload} onClose={() => setWizard(false)}
          onDone={d => { setWizard(false); take(d); toast.success('Here it is. Change what you like, then save it.'); }} />
      )}
      {asking === 'discard' && (
        <ConfirmDialog title="Throw your changes away?" confirmLabel="Yes, throw them away" cancelLabel="Keep them" destructive onConfirm={discard} onCancel={() => setAsking(null)}>
          <p>{stored ? 'The cover goes back to how it was last saved.' : 'This cover has not been saved yet. It will be gone.'}</p>
        </ConfirmDialog>
      )}
      {asking === 'back' && (
        <ConfirmDialog title="Remove the back cover?" confirmLabel="Remove it" cancelLabel="Keep it" destructive onCancel={() => setAsking(null)}
          onConfirm={() => { change(d => ({ ...d, back: null })); setSide('front'); setSelected(null); setAsking(null); }}>
          <p>You can bring it back with “Undo”.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
