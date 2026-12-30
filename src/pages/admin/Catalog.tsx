/**
 * The catalog (#/admin/catalog): one for each term, made of sections. The
 * pages of the offerings, the rooms and the registration form are made from
 * the records each time; the school's own texts are written here. Catalog
 * editors may be limited to some parts by an administrator.
 */
import { useDeferredValue, useMemo, useState } from 'react';
import { BookOpen, Image as ImageIcon, Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { recordAudit } from '../../core/audit';
import { checkCatalog, type CatalogCheck } from '../../core/catalog/checks';
import { withinKinds, withinPresenters, withinSections } from '../../core/catalog/limits';
import { newCatalog, readLook, readSections, sectionsAgain, standardSections } from '../../core/catalog/sections';
import type { CatalogSection } from '../../core/catalog/types';
import { useCatalogLimits } from '../../core/catalog/useLimits';
import { wholeCatalog } from '../../core/catalog/whole';
import type { ID } from '../../core/model';
import { useAuth, usePermission, useStore } from '../../core/react';
import { termsByTime } from '../../core/termOrder';
import { measure, missingLetters } from '../../files/typefaces';
import { EmptyState, Notice, PageHeader, SelectField, TabPanel, Tabs } from '../../ui';
import { ChecksTab } from './catalog/ChecksTab';
import { useCatalogParts, useCatalogRecords, useReadable } from './catalog/data';
import { PreviewTab } from './catalog/PreviewTab';
import { PrintTab } from './catalog/PrintTab';
import { SectionForm } from './catalog/SectionForm';
import { SectionsTab } from './catalog/SectionsTab';
import { CatalogTextForm } from './offerings/CatalogTextForm';
import { PresenterForm } from './presenters/PresenterForm';
import { LoadError, TERM_NONE, TermSelect } from './reports/shared';
import { useSaveWithConflict } from './settings/saving';

type Tab = 'sections' | 'preview' | 'checks' | 'print';

export default function CatalogPage() {
  const canEdit = usePermission('catalog.edit');
  const canCover = usePermission('catalog.cover.edit');
  const canPresenters = usePermission('presenters.edit');
  const canVenues = usePermission('hosts.edit');
  const { limits, loading: limitsLoading } = useCatalogLimits();
  const store = useStore();
  const { user } = useAuth();
  const save = useSaveWithConflict();
  const [params, setParams] = useSearchParams();
  const [choice, setChoice] = useState<string | null>(params.get('term'));
  const [tab, setTab] = useState<Tab>('sections');
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<CatalogSection | null>(null);
  const [opened, setOpened] = useState<{ kind: 'offering' | 'presenter'; id: ID } | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const data = useCatalogRecords(choice);
  const { catalog, records, termId, termKey } = data;
  const read = useReadable(catalog);
  const { pictures, letters } = useCatalogParts(read, records, data.registerUrl);

  // Drawing takes a moment: typing and pressing buttons come first.
  const drawFrom = useDeferredValue(read && records && letters.ready && !pictures.loading ? { read, records, sizes: pictures.sizes } : null);
  const whole = useMemo(() => (drawFrom ? wholeCatalog(drawFrom.read, drawFrom.records, data.registerUrl, { measure, sizes: drawFrom.sizes }, true) : null),
    [drawFrom?.read, drawFrom?.records, drawFrom?.sizes, data.registerUrl]);
  const checks: CatalogCheck[] = useMemo(() => (whole && drawFrom ? checkCatalog({
    sections: drawFrom.read.sections, records: drawFrom.records, all: data.ofTerm, daysOff: drawFrom.records.settings.daysOff ?? [], layout: whole.layout,
    sizes: drawFrom.sizes, unprintable: pictures.unprintable, missingLetters,
  }) : []), [whole, data.ofTerm, pictures.unprintable]);

  const earlier = useMemo(() => termsByTime(data.terms).flatMap(t => { const c = data.catalogs.find(x => x.termId === t.id && x.id !== catalog?.id && x.sections.length); return c ? [{ term: t, catalog: c }] : []; }), [data.terms, data.catalogs, catalog?.id]);
  const loading = data.loading || limitsLoading;
  const pick = (key: string) => { setChoice(key); setPage(0); setFrom(null); setParams(key === TERM_NONE ? {} : { term: key }, { replace: true }); };

  const begin = async () => {
    if (!records) return;
    const source = earlier.find(e => e.catalog.id === (from ?? earlier[0]?.catalog.id))?.catalog;
    const sections = source ? sectionsAgain(readSections(source.sections), records.settings) : standardSections(records.settings, records.offerings);
    const look = source ? readLook(source.look) : undefined;
    setBusy(true);
    const made = newCatalog(records.term, sections, look);
    const r = await save(() => (catalog
      // Only the cover was begun so far.
      ? store.collection('catalogs').update(catalog.id, { sections, look: look ?? made.look }, { expectedVersion: catalog.version })
      : store.collection('catalogs').insert(made)), `The ${made.name} is begun.`);
    setBusy(false);
    if (r.ok && r.value) await recordAudit(store, user, { action: 'create', collection: 'catalogs', recordId: r.value.id, summary: `Began the ${made.name}${source ? `, from the ${source.name}` : ''}.` });
  };

  const sectionById = (id: ID) => read?.sections.find(s => s.id === id);
  const draft = catalog?.status === 'draft';
  const mayEditSection = (s: CatalogSection) => canEdit && !!draft && withinSections(limits, s);
  const mayOpen = (c: NonNullable<CatalogCheck['open']>) => {
    if (c.kind === 'venue') return canVenues;
    if (c.kind === 'section') { const s = sectionById(c.id); return !!s && mayEditSection(s); }
    if (c.kind === 'presenter') return canPresenters && withinPresenters(limits, c.id, data.offerings);
    const o = data.offerings.find(x => x.id === c.id);
    return !!o && canEdit && withinKinds(limits, o);
  };
  const open = (c: NonNullable<CatalogCheck['open']>) => {
    if (c.kind === 'section') setEditing(sectionById(c.id) ?? null);
    else if (c.kind !== 'venue') setOpened({ kind: c.kind, id: c.id });
  };
  const offering = opened?.kind === 'offering' ? data.offerings.find(o => o.id === opened.id) : undefined;
  const presenter = opened?.kind === 'presenter' ? data.presenters.find(p => p.id === opened.id) : undefined;
  const waiting = letters.error ? <Notice tone="danger" title="The pages cannot be shown" action={<button type="button" className="btn-secondary" onClick={letters.retry}>Try again</button>}>{letters.error}</Notice>
    : <p role="status" className="text-base text-gray-800">Laying out the pages…</p>;
  const problems = checks.filter(c => c.level === 'fix').length;

  return (
    <div className="space-y-6">
      <PageHeader title="Catalog" description="The printed catalog of a term. The offerings, rooms and the registration form come from the records; your own texts are written here."
        actions={canCover && <Link className="btn-secondary" to={`/admin/cover${termId ? `?term=${termId}` : ''}`}><ImageIcon className="w-5 h-5" aria-hidden="true" />Cover</Link>} />
      {data.error && <LoadError what="the catalog" error={data.error} />}
      <div className="max-w-md"><TermSelect terms={data.terms} value={termKey} onChange={pick} showNone={data.offerings.some(o => o.termId === null)} /></div>

      {loading ? <p role="status" className="text-base text-gray-800">Loading the catalog…</p> : !records ? null : !catalog || !read || !catalog.sections.length ? (
        canEdit && !limits ? (
          <div className="card space-y-4 max-w-3xl">
            <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2"><BookOpen className="w-6 h-6" aria-hidden="true" />{records.term ? `There is no catalog for ${records.term.name} yet` : 'There is no catalog yet'}</h2>
            {earlier.length > 0 ? (
              <SelectField label="Begin with" value={from ?? earlier[0].catalog.id} onChange={e => setFrom(e.target.value)} help="The sections, their order and your own texts are copied, to be read again. The offerings are those of this term.">
                {earlier.map(e => <option key={e.catalog.id} value={e.catalog.id}>the sections and texts of the {e.catalog.name}</option>)}
                <option value="new">the usual sections</option>
              </SelectField>
            ) : <p className="text-base text-gray-800">It begins with the usual sections: title page, officers, contents, offerings, directions, the policies marked for the catalog in Settings, and the registration form. You can change all of it.</p>}
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void begin()}><Plus className="w-5 h-5" aria-hidden="true" />{busy ? 'One moment…' : 'Begin the catalog'}</button>
          </div>
        ) : <EmptyState icon={<BookOpen className="w-10 h-10" />} title="The catalog of this term has not been begun yet">{limits ? 'Somebody who may change the whole catalog has to begin it.' : 'A catalog editor begins it.'}</EmptyState>
      ) : (
        <>
          {!draft && <Notice title="This catalog is finished">It cannot be changed by accident. To change it, open it again under “Print and finish”.</Notice>}
          {limits && draft && <Notice title="You may change some parts of the catalog">An administrator has limited what you can change. Parts with a lock belong to somebody else.</Notice>}
          <Tabs<Tab> idBase="catalog" label="Parts of the catalog" value={tab} onChange={setTab} tabs={[
            { id: 'sections', label: 'Sections' }, { id: 'preview', label: 'Pages' },
            { id: 'checks', label: problems ? `Things to check (${problems})` : 'Things to check' }, { id: 'print', label: 'Print and finish' },
          ]} />
          <TabPanel idBase="catalog" id={tab}>
            {tab === 'sections' && <SectionsTab catalog={catalog} read={read} settings={records.settings} layout={whole?.layout ?? null} limits={limits} canEdit={canEdit} onEdit={setEditing} />}
            {tab === 'preview' && (whole ? <PreviewTab whole={whole} read={read} pictures={pictures.shown} at={page} onAt={setPage} mayEdit={mayEditSection} onEdit={setEditing} /> : waiting)}
            {tab === 'checks' && (whole ? <ChecksTab checks={checks} mayOpen={mayOpen} onOpen={open} /> : waiting)}
            {tab === 'print' && (whole ? <PrintTab key={catalog.id} catalog={catalog} read={read} records={records} all={data.ofTerm} registerUrl={data.registerUrl} pictures={pictures} checks={checks} mayFinish={canEdit && !limits} /> : waiting)}
          </TabPanel>
          {letters.error && tab === 'sections' && waiting}
        </>
      )}

      {editing && catalog && records && <SectionForm key={editing.id} catalog={catalog} section={editing} settings={records.settings} limited={!!limits} onClose={() => setEditing(null)} />}
      {offering && records && <CatalogTextForm offering={offering} settings={records.settings} offerings={data.offerings} enrolled={null} onClose={() => setOpened(null)} />}
      {presenter && records && <PresenterForm presenter={presenter} settings={records.settings} offerings={data.offerings} terms={data.terms} onClose={() => setOpened(null)} />}
    </div>
  );
}
