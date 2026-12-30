/**
 * #/ — the public list of offerings, made for phones and tablets first.
 * People search and filter, read the details, add offerings to "my
 * registration" (kept for this browser tab) and go on to #/register.
 */
import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Check, Info, MapPin, Plus, Printer, Search, ShoppingBasket, User, X } from 'lucide-react';
import { forCalendar } from '../../core/calendar';
import type { PublicOffering, PublicSchoolInfo } from '../../core/publicRegistration';
import { describeSchedule, formatShortDate, sessionDates } from '../../core/schedule';
import { fileSlug, localISODate } from '../../core/text';
import { Modal } from '../../ui';
import { CalendarButton, CalendarHelp } from '../../ui/CalendarButton';
import { useCalledOff } from '../../app/publicSite';
import { CheckInput } from '../shared/registration/fields';
import { PaperSheet } from '../shared/registration/PaperSheet';
import { availabilityOf, availabilityText, feeText, WEEKDAY_NAMES, weekdaysOf } from '../shared/registration/text';
import { Loading, PublicLayout, Unavailable, useBasket, useFallbackOrg, usePublicCatalog } from './publicShared';
import { CatalogDownloads, PublicPicture } from './PublicFiles';

export default function PublicCatalog() {
  const { state, reload } = usePublicCatalog();
  const fallbackOrg = useFallbackOrg();
  const [paper, setPaper] = useState(false);

  if (state.status === 'unavailable') {
    return <PublicLayout org={fallbackOrg}><Unavailable org={fallbackOrg} reason="none" /></PublicLayout>;
  }
  if (state.status === 'loading') {
    return <PublicLayout org={fallbackOrg}><Loading what="the classes and events" /></PublicLayout>;
  }
  if (state.status === 'error') {
    return <PublicLayout org={fallbackOrg}><Unavailable org={fallbackOrg} reason="failed" onRetry={reload} /></PublicLayout>;
  }
  if (paper) {
    return <MailInForm info={state.info} offerings={state.offerings} onBack={() => setPaper(false)} />;
  }
  return <Catalog info={state.info} offerings={state.offerings} onPrintForm={() => setPaper(true)} />;
}

/** The mail-in form built from what the public may see. */
function MailInForm({ info, offerings, onBack }: { info: PublicSchoolInfo; offerings: PublicOffering[]; onBack: () => void }) {
  const [copy, setCopy] = useState(!!info.directory);
  const terms = [...new Set(offerings.map(o => o.termName).filter(Boolean))];
  const rows = offerings
    .filter(o => o.window.canRegister)
    .map(o => ({ id: o.id, number: o.number, title: o.title, kind: o.kind, when: describeSchedule(o.schedule), feeCents: o.feeCents, memberFeeCents: o.memberFeeCents }));
  return (
    <PublicLayout org={info.org} wide>
      <div className="flex flex-wrap gap-3 mb-4 print:hidden">
        <button type="button" className="btn-xl-secondary" onClick={onBack}>
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />Back to the list
        </button>
        <button type="button" className="btn-xl-primary" onClick={() => window.print()}>
          <Printer className="w-5 h-5" aria-hidden="true" />Print the form
        </button>
      </div>
      <div className="mb-3 print:hidden">
        <CheckInput id="mail-in-copy" size="large" checked={copy} onChange={e => setCopy(e.target.checked)} label="Print it twice, so that I have a copy for my records" />
      </div>
      <p className="mb-4 text-lg print:hidden">
        To save the form as a PDF instead, choose Print and then pick “Save as PDF” as the printer.
      </p>
      <PaperSheet
        org={info.org}
        termName={terms.length === 1 ? terms[0] : null}
        rows={rows}
        formFields={info.formFields}
        rules={info.registration}
        membership={info.membershipLabel ? { label: info.membershipLabel, feeCents: 0 } : null}
        policies={info.policies}
        kinds={info.offeringKinds}
        directory={info.directory}
        keepCopy={copy}
      />
    </PublicLayout>
  );
}

interface Filters { text: string; kind: string; category: string; weekday: string; term: string }
const NO_FILTERS: Filters = { text: '', kind: '', category: '', weekday: '', term: '' };

function matches(o: PublicOffering, f: Filters): boolean {
  if (f.kind && o.kind !== f.kind) return false;
  if (f.category && o.category !== f.category) return false;
  if (f.term && (o.termId ?? '') !== f.term) return false;
  if (f.weekday && !weekdaysOf(o.schedule).includes(Number(f.weekday))) return false;
  const words = f.text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [o.number, o.title, o.subtitle, o.description, o.catalogBlurb, o.category, ...o.presenterNames, o.venueName]
    .filter(Boolean).join(' ').toLowerCase();
  return words.every(w => hay.includes(w));
}

function Catalog({ info, offerings, onPrintForm }: { info: PublicSchoolInfo; offerings: PublicOffering[]; onPrintForm: () => void }) {
  const basket = useBasket();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [detail, setDetail] = useState<PublicOffering | null>(null);
  const ids = useId();
  const online = info.registration.publicFormEnabled;
  const kindLabel = (key: string) => info.offeringKinds.find(k => k.key === key)?.label ?? key;

  const options = useMemo(() => ({
    kinds: [...new Set(offerings.map(o => o.kind))],
    categories: [...new Set(offerings.map(o => o.category).filter(Boolean))].sort(),
    weekdays: [...new Set(offerings.flatMap(o => weekdaysOf(o.schedule)))].sort(),
    terms: [...new Map(offerings.filter(o => o.termId).map(o => [o.termId as string, o.termName ?? ''])).entries()],
  }), [offerings]);
  const shown = offerings.filter(o => matches(o, filters));
  const chosen = basket.ids.filter(id => offerings.some(o => o.id === id));
  const set = (k: keyof Filters, v: string) => setFilters(f => ({ ...f, [k]: v }));
  const filtered = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);
  const select = 'input-lg';
  const calledOff = useCalledOff();

  return (
    <PublicLayout org={info.org} wide>
      <div className="space-y-6 pb-28">
        <div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900">Classes and events</h1>
          <p className="mt-2 text-lg text-gray-800">
            {online
              ? 'Choose what you would like to attend with “Add to my registration”, then press “Register”.'
              : 'Online registration is closed for now. You can still register with the mail-in form.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" className="btn-xl-secondary" onClick={onPrintForm}>
              <Printer className="w-5 h-5" aria-hidden="true" />{online ? 'Prefer paper? Print a mail-in form' : 'Print a mail-in form'}
            </button>
            <CatalogDownloads catalogs={info.catalogs} />
          </div>
        </div>

        <form role="search" aria-label="Find classes and events" onSubmit={e => e.preventDefault()}
          className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2 lg:col-span-4">
            <label htmlFor={`${ids}-text`} className="label-lg">Search</label>
            <div className="relative">
              <Search className="w-6 h-6 text-gray-600 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input id={`${ids}-text`} type="search" className="input-lg pl-12" value={filters.text}
                placeholder="Title, topic, presenter or number" onChange={e => set('text', e.target.value)} />
            </div>
          </div>
          {options.kinds.length > 1 && (
            <div>
              <label htmlFor={`${ids}-kind`} className="label-lg">Type</label>
              <select id={`${ids}-kind`} className={select} value={filters.kind} onChange={e => set('kind', e.target.value)}>
                <option value="">All types</option>
                {options.kinds.map(k => <option key={k} value={k}>{kindLabel(k)}</option>)}
              </select>
            </div>
          )}
          {options.categories.length > 1 && (
            <div>
              <label htmlFor={`${ids}-category`} className="label-lg">Subject</label>
              <select id={`${ids}-category`} className={select} value={filters.category} onChange={e => set('category', e.target.value)}>
                <option value="">All subjects</option>
                {options.categories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          )}
          {options.weekdays.length > 1 && (
            <div>
              <label htmlFor={`${ids}-weekday`} className="label-lg">Day of the week</label>
              <select id={`${ids}-weekday`} className={select} value={filters.weekday} onChange={e => set('weekday', e.target.value)}>
                <option value="">Any day</option>
                {options.weekdays.map(d => <option key={d} value={String(d)}>{WEEKDAY_NAMES[d]}</option>)}
              </select>
            </div>
          )}
          {options.terms.length > 1 && (
            <div>
              <label htmlFor={`${ids}-term`} className="label-lg">Term</label>
              <select id={`${ids}-term`} className={select} value={filters.term} onChange={e => set('term', e.target.value)}>
                <option value="">All terms</option>
                {options.terms.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </div>
          )}
          {filtered && (
            <div className="sm:col-span-2 lg:col-span-4">
              <button type="button" className="btn-xl-secondary" onClick={() => setFilters(NO_FILTERS)}>
                <X className="w-5 h-5" aria-hidden="true" />Clear the search
              </button>
            </div>
          )}
        </form>

        <p role="status" className="text-lg text-gray-800">
          {offerings.length === 0
            ? 'Nothing is open for registration at the moment. Please check again soon.'
            : filtered ? `Showing ${shown.length} of ${offerings.length}.` : `${offerings.length} ${offerings.length === 1 ? 'offering' : 'offerings'}.`}
        </p>

        <ul className="grid gap-5 grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))]" aria-label="Classes and events">
          {shown.map(o => (
            <li key={o.id}>
              <OfferingCard o={o} info={info} chosen={basket.has(o.id)} online={online}
                onToggle={() => basket.toggle(o.id)} onDetails={() => setDetail(o)} kindLabel={kindLabel(o.kind)} />
            </li>
          ))}
        </ul>
        {shown.length > 0 && (
          <section aria-label="Calendar file" className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-6 text-lg">
            <CalendarButton className="btn-xl-secondary" label={filtered ? `Calendar file of these ${shown.length === 1 ? 'dates' : `${shown.length} classes`}` : 'Calendar file of all classes'}
              offerings={shown.map(forCalendar)} name={info.org.name || 'Classes and events'} fileName="classes" timeZone={info.timezone} calledOff={calledOff} from={localISODate()} />
            <p className="mt-2 text-gray-800">For Google Calendar, Outlook, Thunderbird, Apple Calendar and others. It does not register you.</p>
            <CalendarHelp />
          </section>
        )}
      </div>

      {online && chosen.length > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-40 bg-white border-t-2 border-blue-700 shadow-2xl print:hidden pb-[var(--sab)]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-lg font-semibold text-gray-900 flex items-center gap-2">
              <ShoppingBasket className="w-6 h-6 text-blue-800" aria-hidden="true" />
              {chosen.length} chosen
            </p>
            <Link to="/register" className="btn-xl-primary">Register</Link>
          </div>
        </div>
      )}

      {detail && (
        <OfferingDetails o={detail} info={info} chosen={basket.has(detail.id)} online={online}
          kindLabel={kindLabel(detail.kind)} onToggle={() => basket.toggle(detail.id)} onClose={() => setDetail(null)} />
      )}
    </PublicLayout>
  );
}

function AvailabilityBadge({ o }: { o: PublicOffering }) {
  const a = availabilityOf(o);
  const tone = a === 'closed' || a === 'full' ? 'bg-gray-200 text-gray-900 border-gray-500'
    : a === 'waitlist' ? 'bg-amber-100 text-amber-950 border-amber-500'
      : a === 'few' ? 'bg-blue-50 text-blue-950 border-blue-400'
        : 'bg-green-50 text-green-950 border-green-500';
  const word = a === 'closed' ? 'Closed' : a === 'waitlist' ? 'Waitlist' : a === 'full' ? 'Full' : 'Open';
  return (
    <p className={`border rounded-lg px-3 py-2 text-base ${tone}`}>
      <strong>{word}.</strong>{' '}
      {a === 'closed' ? o.window.message : availabilityText(o).replace(/^Full\. /, '')}
      {a !== 'closed' && o.window.status === 'late' && <span className="block">{o.window.message}</span>}
    </p>
  );
}

function canAdd(o: PublicOffering): boolean {
  const a = availabilityOf(o);
  return a !== 'closed' && a !== 'full';
}

function AddButton({ o, chosen, onToggle, large = true }: { o: PublicOffering; chosen: boolean; onToggle: () => void; large?: boolean }) {
  if (!canAdd(o) && !chosen) return null;
  const cls = large ? (chosen ? 'btn-xl-secondary' : 'btn-xl-primary') : (chosen ? 'btn-secondary' : 'btn-primary');
  return (
    <button type="button" className={`${cls} w-full sm:w-auto`} onClick={onToggle}>
      {chosen ? <X className="w-5 h-5" aria-hidden="true" /> : <Plus className="w-5 h-5" aria-hidden="true" />}
      {chosen ? 'Remove from my registration' : availabilityOf(o) === 'waitlist' ? 'Add (join the waitlist)' : 'Add to my registration'}
      <span className="sr-only">: {o.title}</span>
    </button>
  );
}

function OfferingCard({ o, info, chosen, online, onToggle, onDetails, kindLabel }: {
  o: PublicOffering; info: PublicSchoolInfo; chosen: boolean; online: boolean; onToggle: () => void; onDetails: () => void; kindLabel: string;
}) {
  const headingId = useId();
  return (
    <article aria-labelledby={headingId}
      className={`h-full bg-white rounded-2xl border-2 ${chosen ? 'border-blue-700' : 'border-gray-200'} overflow-hidden flex flex-col`}>
      <PublicPicture url={o.imageUrl} fileKey={o.imageKey} alt="" className="w-full h-44 object-cover bg-gray-100" />
      <div className="p-5 flex-1 flex flex-col gap-3">
        <p className="text-base text-gray-700">
          <span className="font-bold text-gray-900">No. {o.number}</span> · {kindLabel}{o.category ? ` · ${o.category}` : ''}
          {o.featured && <span className="ml-2 badge bg-amber-100 text-amber-900 border border-amber-300">Featured</span>}
        </p>
        <h2 id={headingId} className="text-2xl font-bold text-gray-900 leading-snug">{o.title}</h2>
        {o.subtitle && <p className="text-lg text-gray-800 -mt-2">{o.subtitle}</p>}
        <p className="flex items-start gap-2 text-lg"><CalendarDays className="w-5 h-5 mt-1 shrink-0 text-gray-600" aria-hidden="true" />{describeSchedule(o.schedule)}</p>
        {o.venueName && <p className="flex items-start gap-2 text-lg"><MapPin className="w-5 h-5 mt-1 shrink-0 text-gray-600" aria-hidden="true" />{o.venueName}</p>}
        {o.presenterBios.length > 0 && (
          <div className="flex items-center gap-3">
            <div className="flex -space-x-2 shrink-0">
              {o.presenterBios.map(p => p.photoUrl || p.photoKey
                ? <PublicPicture key={p.name} url={p.photoUrl} fileKey={p.photoKey} alt={p.name} className="w-11 h-11 rounded-full object-cover border-2 border-white bg-gray-100" />
                : <span key={p.name} className="w-11 h-11 rounded-full bg-gray-200 border-2 border-white flex items-center justify-center" aria-hidden="true"><User className="w-5 h-5 text-gray-600" /></span>)}
            </div>
            <p className="text-lg">With {o.presenterNames.join(' and ')}</p>
          </div>
        )}
        <p className="text-lg"><span className="font-semibold">Fee:</span> {feeText(o, info.membershipLabel)}</p>
        <AvailabilityBadge o={o} />
        {chosen && (
          <p className="flex items-center gap-2 text-lg font-semibold text-blue-900">
            <Check className="w-6 h-6" aria-hidden="true" />In your registration
          </p>
        )}
        <div className="mt-auto pt-2 flex flex-col sm:flex-row flex-wrap gap-3">
          <button type="button" className="btn-xl-secondary w-full sm:w-auto" onClick={onDetails}>
            <Info className="w-5 h-5" aria-hidden="true" />Details<span className="sr-only">: {o.title}</span>
          </button>
          {online && <AddButton o={o} chosen={chosen} onToggle={onToggle} />}
        </div>
      </div>
    </article>
  );
}

function Paragraphs({ text }: { text: string }) {
  return <>{text.split(/\n\s*\n/).filter(p => p.trim()).map((p, i) => <p key={i} className="whitespace-pre-line">{p.trim()}</p>)}</>;
}

function OfferingDetails({ o, info, chosen, online, kindLabel, onToggle, onClose }: {
  o: PublicOffering; info: PublicSchoolInfo; chosen: boolean; online: boolean; kindLabel: string; onToggle: () => void; onClose: () => void;
}) {
  const dates = sessionDates(o.schedule);
  const calledOff = useCalledOff();
  return (
    <Modal
      title={o.title}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-xl-secondary" onClick={onClose}>Back to the list</button>
          {online && <AddButton o={o} chosen={chosen} onToggle={onToggle} />}
        </>
      }
    >
      <div className="space-y-4 text-lg text-gray-900">
        <PublicPicture url={o.imageUrl} fileKey={o.imageKey} alt="" className="w-full max-h-72 object-cover rounded-xl bg-gray-100" />
        <p className="text-base text-gray-700"><span className="font-bold text-gray-900">No. {o.number}</span> · {kindLabel}{o.category ? ` · ${o.category}` : ''}{o.termName ? ` · ${o.termName}` : ''}</p>
        {o.subtitle && <p className="text-xl">{o.subtitle}</p>}
        <Paragraphs text={o.description || o.catalogBlurb || ''} />
        <section>
          <h3 className="text-xl font-bold">When</h3>
          <p>{describeSchedule(o.schedule)}</p>
          {dates.length > 1 && dates.length <= 30 && (
            <details className="mt-1">
              <summary className="cursor-pointer font-semibold text-blue-800 underline min-h-[44px] flex items-center">All {dates.length} dates</summary>
              <ul className="list-disc pl-6">{dates.map(d => <li key={d}>{formatShortDate(d)}</li>)}</ul>
            </details>
          )}
        </section>
        {!!o.topics?.length && (
          <section>
            <h3 className="text-xl font-bold">What each meeting is about</h3>
            <ol className="mt-1 space-y-2">
              {o.topics.map(t => (
                <li key={t.date}>
                  <span className="font-semibold">{formatShortDate(t.date)}:</span> {t.title}{t.speaker ? `${t.title ? ', with ' : 'With '}${t.speaker}` : ''}
                  {t.text && <span className="block text-gray-800">{t.text}</span>}
                </li>
              ))}
            </ol>
          </section>
        )}
        {(o.venueName || o.venueAddress) && (
          <section>
            <h3 className="text-xl font-bold">Where</h3>
            {o.venueName && <p>{o.venueName}</p>}
            {o.venueAddress && <p>{o.venueAddress}</p>}
          </section>
        )}
        <div>
          <CalendarButton className="btn-xl-secondary" offerings={[forCalendar(o)]} name={o.title} fileName={fileSlug(o.title, 'class')} timeZone={info.timezone} calledOff={calledOff} from={localISODate()} />
          {dates.length > 0 && <CalendarHelp />}
        </div>
        {o.hostName && <p><span className="font-semibold">Hosted by</span> {o.hostName}</p>}
        {o.presenterBios.length > 0 && (
          <section>
            <h3 className="text-xl font-bold">{o.presenterBios.length === 1 ? 'Presenter' : 'Presenters'}</h3>
            <ul className="space-y-4 mt-2">
              {o.presenterBios.map(p => (
                <li key={p.name} className="flex gap-4 items-start">
                  <PublicPicture url={p.photoUrl} fileKey={p.photoKey} alt={p.name} className="w-20 h-20 rounded-xl object-cover shrink-0 bg-gray-100" />
                  <div>
                    <p className="font-bold">{p.name}</p>
                    {p.bio && <Paragraphs text={p.bio} />}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section>
          <h3 className="text-xl font-bold">Fee and places</h3>
          <p>{feeText(o, info.membershipLabel)}{o.doorPriceCents !== null ? ` · At the door: ${feeText({ feeCents: o.doorPriceCents, memberFeeCents: null })}` : ''}</p>
          <AvailabilityBadge o={o} />
        </section>
      </div>
    </Modal>
  );
}
