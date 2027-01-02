/**
 * #/classes — the public list of offerings, made for phones and tablets first:
 * month by month, each with a calendar leaf. People search and filter, read
 * the details, add offerings to "my registration" (kept for this browser tab)
 * and go on to #/register. #/classes?show=<id> opens the details of one.
 */
import { useId, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarClock, CalendarDays, Check, CheckCircle2, ChevronDown, MapPin, Plus, Printer, Search, ShoppingBasket, User, X } from 'lucide-react';
import { forCalendar } from '../../core/calendar';
import type { PublicOffering, PublicSchoolInfo } from '../../core/publicRegistration';
import { formatCents } from '../../core/money';
import { describeSchedule, firstSessionDate, formatShortDate, sessionDates, shortSchedule } from '../../core/schedule';
import { fileSlug, localISODate } from '../../core/text';
import { Modal } from '../../ui';
import { CalendarButton, CalendarHelp } from '../../ui/CalendarButton';
import { useCalledOff } from '../../app/publicSite';
import { CheckInput } from '../shared/registration/fields';
import { PaperSheet } from '../shared/registration/PaperSheet';
import { availabilityOf, availabilityText, feeText, WEEKDAY_NAMES, weekdaysOf } from '../shared/registration/text';
import { Artwork, DateLeaf, kindTone, monthName, nextDate, registrationNote, startOf } from './look';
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

/** One button of a row in which exactly one is pressed. */
const chip = (on: boolean) => `inline-flex items-center min-h-[44px] px-4 rounded-full border-2 text-base font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-300 ${
  on ? 'bg-[var(--site-main)] border-[var(--site-main)] text-white' : 'bg-white border-[var(--site-line)] text-gray-900 hover:border-[var(--site-main)] hover:bg-[var(--site-tint)]'}`;

/** In months, by the first meeting; what has no date comes last. */
function byMonth(list: readonly PublicOffering[]): { month: string | null; offerings: PublicOffering[] }[] {
  const keyed = list.map(o => ({ o, day: firstSessionDate(o.schedule) ?? '' }))
    .sort((a, b) => (!a.day || !b.day ? Number(!a.day) - Number(!b.day) : a.day.localeCompare(b.day) || startOf(a.o).localeCompare(startOf(b.o))));
  const out = new Map<string, PublicOffering[]>();
  for (const { o, day } of keyed) out.set(day.slice(0, 7), [...(out.get(day.slice(0, 7)) ?? []), o]);
  return [...out].map(([month, offerings]) => ({ month: month || null, offerings }));
}

function Catalog({ info, offerings, onPrintForm }: { info: PublicSchoolInfo; offerings: PublicOffering[]; onPrintForm: () => void }) {
  const basket = useBasket();
  const options = useMemo(() => ({
    kinds: info.offeringKinds.map(k => k.key).filter(k => offerings.some(o => o.kind === k)),
    categories: [...new Set(offerings.map(o => o.category).filter(Boolean))].sort(),
    weekdays: [...new Set(offerings.flatMap(o => weekdaysOf(o.schedule)))].sort(),
    terms: [...new Map(offerings.filter(o => o.termId).map(o => [o.termId as string, o.termName ?? ''])).entries()],
  }), [offerings, info.offeringKinds]);
  // With several terms, the list opens with the one the school is busy with.
  const start: Filters = { ...NO_FILTERS, term: options.terms.length > 1 && options.terms.some(([id]) => id === info.currentTermId) ? info.currentTermId as string : '' };
  const [filters, setFilters] = useState<Filters>(start);
  const [more, setMore] = useState(false);
  const [params, setParams] = useSearchParams();
  const [detailId, setDetailId] = useState<string | null>(() => params.get('show'));
  const detail = offerings.find(o => o.id === detailId) ?? null;
  const closeDetail = () => { setDetailId(null); if (params.has('show')) setParams({}, { replace: true }); };
  const ids = useId();
  const online = info.registration.publicFormEnabled;
  const kindLabel = (key: string) => info.offeringKinds.find(k => k.key === key)?.label ?? key;

  const shown = offerings.filter(o => matches(o, filters));
  const months = byMonth(shown);
  const chosen = offerings.filter(o => basket.has(o.id));
  const chosenCents = chosen.reduce((sum, o) => sum + o.feeCents, 0);
  const set = (k: keyof Filters, v: string) => setFilters(f => ({ ...f, [k]: v }));
  const filtered = JSON.stringify(filters) !== JSON.stringify(start);
  const narrowed = [filters.category, filters.weekday, filters.term !== start.term ? 'term' : ''].filter(Boolean).length;
  const calledOff = useCalledOff();
  const note = registrationNote(info, offerings);
  // When nothing can be registered for, the reason stands once at the top instead of on every card.
  const allClosed = offerings.length > 0 && offerings.every(o => !o.window.canRegister);

  return (
    <PublicLayout org={info.org} wide>
      <div className="space-y-5 pb-28">
        <div className="space-y-3">
          <h1 className="text-3xl sm:text-5xl font-bold">Classes and events</h1>
          {note && (
            <p className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-lg font-semibold ${note.state === 'open' ? 'bg-green-50 border-green-600 text-green-950' : 'bg-amber-50 border-amber-500 text-amber-950'}`}>
              {note.state === 'open' ? <CheckCircle2 className="w-6 h-6 mt-0.5 shrink-0" aria-hidden="true" /> : <CalendarClock className="w-6 h-6 mt-0.5 shrink-0" aria-hidden="true" />}
              {note.text}
            </p>
          )}
          <p className="text-lg text-gray-800">
            {!online ? 'You can still register with the mail-in form.'
              : allClosed ? 'You can look at everything here already.'
                : 'Press “Add” for everything you would like to attend, then “Register”.'}
          </p>
        </div>

        <form role="search" aria-label="Find classes and events" onSubmit={e => e.preventDefault()} className="space-y-3">
          {options.kinds.length > 1 && (
            <div role="group" aria-label="Type" className="flex flex-wrap gap-2">
              <button type="button" className={chip(!filters.kind)} aria-pressed={!filters.kind} onClick={() => set('kind', '')}>All</button>
              {options.kinds.map(k => <button key={k} type="button" className={chip(filters.kind === k)} aria-pressed={filters.kind === k} onClick={() => set('kind', k)}>{kindLabel(k)}</button>)}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr] items-end">
            <div className="sm:col-span-2 lg:col-span-1">
              <label htmlFor={`${ids}-text`} className="label-lg max-sm:sr-only">Search</label>
              <div className="relative">
                <Search className="w-6 h-6 text-gray-600 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input id={`${ids}-text`} type="search" className="input-lg pl-12" value={filters.text}
                  placeholder="Title, topic or presenter" onChange={e => set('text', e.target.value)} />
              </div>
            </div>
            {options.categories.length + options.weekdays.length + options.terms.length > 3 && (
              <button type="button" className="sm:hidden btn-secondary" aria-expanded={more} onClick={() => setMore(m => !m)}>
                <ChevronDown className={`w-5 h-5 ${more ? 'rotate-180' : ''}`} aria-hidden="true" />
                {more ? 'Fewer ways to search' : `By subject, day or term${narrowed ? ` (${narrowed} chosen)` : ''}`}
              </button>
            )}
            {options.categories.length > 1 && (
              <div className={more ? '' : 'max-sm:hidden'}>
                <label htmlFor={`${ids}-category`} className="label-lg">Subject</label>
                <select id={`${ids}-category`} className="input-lg" value={filters.category} onChange={e => set('category', e.target.value)}>
                  <option value="">All subjects</option>
                  {options.categories.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            )}
            {options.weekdays.length > 1 && (
              <div className={more ? '' : 'max-sm:hidden'}>
                <label htmlFor={`${ids}-weekday`} className="label-lg">Day of the week</label>
                <select id={`${ids}-weekday`} className="input-lg" value={filters.weekday} onChange={e => set('weekday', e.target.value)}>
                  <option value="">Any day</option>
                  {options.weekdays.map(d => <option key={d} value={String(d)}>{WEEKDAY_NAMES[d]}</option>)}
                </select>
              </div>
            )}
            {options.terms.length > 1 && (
              <div className={more ? '' : 'max-sm:hidden'}>
                <label htmlFor={`${ids}-term`} className="label-lg">Term</label>
                <select id={`${ids}-term`} className="input-lg" value={filters.term} onChange={e => set('term', e.target.value)}>
                  <option value="">All terms</option>
                  {options.terms.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <p role="status" className="text-lg text-gray-800">
              {offerings.length === 0
                ? 'Nothing is open for registration at the moment. Please check again soon.'
                : filtered ? `Showing ${shown.length} of ${offerings.length}.` : `${shown.length} ${shown.length === 1 ? 'offering' : 'offerings'}.`}
            </p>
            {filtered && <button type="button" className="btn-ghost" onClick={() => setFilters(start)}><X className="w-5 h-5" aria-hidden="true" />Clear the search</button>}
          </div>
        </form>

        {shown.length > 8 && months.length > 1 && (
          <nav aria-label="Months" className="flex flex-wrap items-center gap-2">
            {months.map(({ month }) => (
              <button key={month ?? 'none'} type="button" className="inline-flex items-center min-h-[44px] px-3 rounded-lg bg-[var(--site-tint)] border border-[var(--site-line)] text-base font-semibold hover:bg-white focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-300"
                onClick={() => { const h = document.getElementById(`${ids}-${month ?? 'none'}`); h?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); h?.focus({ preventScroll: true }); }}>
                <span className="sr-only">Go to </span>{month ? monthName(month).split(' ')[0] : 'No date'}
              </button>
            ))}
          </nav>
        )}

        {months.map(({ month, offerings: list }) => {
          const name = month ? monthName(month) : 'Without a date';
          return (
            <section key={name} aria-labelledby={`${ids}-${month ?? 'none'}`}>
              <h2 id={`${ids}-${month ?? 'none'}`} tabIndex={-1} className="outline-none scroll-mt-4 text-3xl font-bold border-b-4 site-underline w-fit pr-4 mb-4">{name}</h2>
              <ul className="grid gap-4 sm:gap-5 grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))]">
                {list.map(o => (
                  <li key={o.id}>
                    <OfferingCard o={o} info={info} chosen={basket.has(o.id)} online={online} quiet={allClosed}
                      onToggle={() => basket.toggle(o.id)} onDetails={() => setDetailId(o.id)} kindLabel={kindLabel(o.kind)} />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}

        <section aria-labelledby={`${ids}-paper`} className="bg-white rounded-2xl border border-gray-300 shadow-sm p-4 sm:p-6 text-lg space-y-4">
          <h2 id={`${ids}-paper`} className="text-2xl font-bold">On paper, or in your calendar</h2>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn-xl-secondary" onClick={onPrintForm}>
              <Printer className="w-5 h-5" aria-hidden="true" />Print a mail-in form
            </button>
            <CatalogDownloads catalogs={info.catalogs} />
            {shown.length > 0 && (
              <CalendarButton className="btn-xl-secondary" label={filtered ? `Calendar file of these ${shown.length === 1 ? 'dates' : `${shown.length} classes`}` : 'Calendar file of all classes'}
                offerings={shown.map(forCalendar)} name={info.org.name || 'Classes and events'} fileName="classes" timeZone={info.timezone} calledOff={calledOff} from={localISODate()} />
            )}
          </div>
          {shown.length > 0 && (
            <div>
              <p className="text-gray-800">The calendar file is for Google Calendar, Outlook, Thunderbird, Apple Calendar and others. It does not register you.</p>
              <CalendarHelp />
            </div>
          )}
        </section>
      </div>

      {online && chosen.length > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-40 bg-white border-t-4 border-[var(--site-main)] shadow-2xl print:hidden pb-[var(--sab)]">
          <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="text-xl font-bold text-gray-900 flex items-center gap-2">
              <ShoppingBasket className="w-6 h-6 text-blue-800" aria-hidden="true" />
              {chosen.length} chosen<span className="tabular-nums"> · {formatCents(chosenCents)}</span>
            </p>
            <Link to="/register" className="btn-xl-primary px-8">Register</Link>
          </div>
        </div>
      )}

      {detail && (
        <OfferingDetails o={detail} info={info} chosen={basket.has(detail.id)} online={online}
          kindLabel={kindLabel(detail.kind)} onToggle={() => basket.toggle(detail.id)} onClose={closeDetail} />
      )}
    </PublicLayout>
  );
}

function AvailabilityBadge({ o }: { o: PublicOffering }) {
  const a = availabilityOf(o);
  // A box only where there is something to know before choosing.
  if (a === 'open' && o.window.status !== 'late') {
    return <p className="flex items-center gap-1.5 text-base font-semibold text-green-900"><CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />{availabilityText(o)}</p>;
  }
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

/** On a card only its first word is seen; screen readers get all of it. */
function AddButton({ o, chosen, onToggle, brief = false }: { o: PublicOffering; chosen: boolean; onToggle: () => void; brief?: boolean }) {
  if (!canAdd(o) && !chosen) return null;
  const waits = availabilityOf(o) === 'waitlist';
  const rest = brief ? 'sr-only' : '';
  return (
    <button type="button" className={`${chosen ? 'btn-xl-secondary' : 'btn-xl-primary'} ${brief ? '!px-3' : 'w-full sm:w-auto'}`} onClick={onToggle}>
      {chosen ? <X className="w-5 h-5 shrink-0" aria-hidden="true" /> : <Plus className="w-5 h-5 shrink-0" aria-hidden="true" />}
      <span>
        {chosen ? <>Remove <span className={rest}>from my registration</span></> : waits ? <>Add <span className={rest}>(join the waitlist)</span></> : <>Add <span className={rest}>to my registration</span></>}
        <span className="sr-only">: {o.title}</span>
      </span>
    </button>
  );
}

function OfferingCard({ o, info, chosen, online, quiet, onToggle, onDetails, kindLabel }: {
  o: PublicOffering; info: PublicSchoolInfo; chosen: boolean; online: boolean; /** Registration is closed for everything, which is said at the top. */ quiet: boolean;
  onToggle: () => void; onDetails: () => void; kindLabel: string;
}) {
  const headingId = useId();
  const add = online && (canAdd(o) || chosen);
  const line = 'flex items-start gap-2 text-base';
  const sign = 'w-5 h-5 mt-0.5 shrink-0 text-gray-600';
  const faces = o.presenterBios.filter(p => p.photoUrl || p.photoKey);
  const blurb = o.catalogBlurb || o.description;
  return (
    <article aria-labelledby={headingId}
      className={`h-full rounded-2xl border-2 shadow-md ${chosen ? 'border-[var(--site-main)] bg-[var(--site-tint)]' : 'border-transparent ring-1 ring-gray-300 bg-white'} overflow-hidden flex flex-col`}>
      <div className="relative">
        <Artwork o={o} className="w-full h-44 sm:h-52" />
        <span className={`absolute top-3 left-3 rounded-full px-3 py-1 text-sm font-bold text-white shadow ${kindTone(info.offeringKinds, o.kind)}`}>{kindLabel}</span>
        <div className="absolute -bottom-5 right-4"><DateLeaf date={nextDate(o.schedule, localISODate())} tone={kindTone(info.offeringKinds, o.kind)} /></div>
      </div>
      <div className="p-4 sm:p-5 flex-1 flex flex-col gap-3">
        <div>
          <div className="pr-20">
            <p className="text-base text-gray-700">
              <span className="font-bold text-gray-900">No. {o.number}</span>{o.category ? ` · ${o.category}` : ''}
              {o.featured && <span className="ml-2 badge bg-amber-100 text-amber-900 border border-amber-300">Featured</span>}
            </p>
          </div>
          <h3 id={headingId} className="mt-1 text-[1.45rem] font-bold text-gray-950 leading-tight">{o.title}</h3>
          {o.subtitle && <p className="text-base text-gray-800">{o.subtitle}</p>}
        </div>
        <div className="space-y-1.5">
          <p className={line}><CalendarDays className={sign} aria-hidden="true" /><span>{shortSchedule(o.schedule)}</span></p>
          {o.venueName && <p className={line}><MapPin className={sign} aria-hidden="true" /><span>{o.venueName}</span></p>}
          {o.presenterNames.length > 0 && (
            <div className="flex items-center gap-2 text-base">
              {faces.length > 0
                ? <span className="flex -space-x-2 shrink-0">{faces.map(p => <PublicPicture key={p.name} url={p.photoUrl} fileKey={p.photoKey} alt={p.name} className="w-11 h-11 rounded-full object-cover border-2 border-white bg-gray-100" />)}</span>
                : <User className="w-5 h-5 shrink-0 text-gray-600" aria-hidden="true" />}
              <p>With {o.presenterNames.join(' and ')}</p>
            </div>
          )}
        </div>
        {blurb && <p className="max-sm:hidden text-base text-gray-800 line-clamp-2">{blurb}</p>}
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-xl font-bold"><span className="sr-only">Fee: </span>{feeText(o, info.membershipLabel)}</p>
          {!quiet && <AvailabilityBadge o={o} />}
        </div>
        {chosen && (
          <p className="flex items-center gap-2 text-lg font-semibold text-blue-900">
            <Check className="w-6 h-6" aria-hidden="true" />In your registration
          </p>
        )}
        <div className={`grid gap-3 ${add ? 'grid-cols-2' : ''}`}>
          <button type="button" className="btn-xl-secondary !px-3" onClick={onDetails}>Details<span className="sr-only">: {o.title}</span></button>
          {online && <AddButton o={o} chosen={chosen} onToggle={onToggle} brief />}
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
        <Artwork o={o} className="w-full h-60 sm:h-80 rounded-xl" />
        <p className="text-base text-gray-700"><span className="font-bold text-gray-900">No. {o.number}</span> · {kindLabel}{o.category ? ` · ${o.category}` : ''}{o.termName ? ` · ${o.termName}` : ''}</p>
        {o.subtitle && <p className="text-xl">{o.subtitle}</p>}
        <Paragraphs text={o.description || o.catalogBlurb || ''} />
        <section>
          <h3 className="text-xl font-bold">When</h3>
          <p>{shortSchedule(o.schedule)}</p>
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
