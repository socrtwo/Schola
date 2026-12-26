/**
 * Posters (#/admin/posters): publicity.edit makes them and asks for approval;
 * posters.approve approves them. A poster can be printed either way: the
 * approval is shown, not enforced.
 *
 * One US Letter poster per one-off offering (kinds that do not recur:
 * lectures, workshops, trips…), for the coming week or a whole term, printed
 * all at once (one per page) or one at a time. PDF files come from the print
 * window's "Save as PDF" for now; sending posters to a printer by email is
 * planned for a later version and the screen says so.
 */
import { useEffect, useMemo, useState } from 'react';
import { Image as ImageIcon, Printer } from 'lucide-react';
import type { ID, Offering } from '../../core/model';
import { usePermission, useQuery, useSettings, useStore } from '../../core/react';
import { weekContaining } from '../../core/schedule';
import { isISODate, localISODate } from '../../core/text';
import { defaultEmailWeek, weekLabel } from '../../core/weekly';
import { EmptyState, Notice, PageHeader, SelectField, TextField } from '../../ui';
import { Poster, POSTER_THEMES, PosterFrameStyles, type PosterTheme } from './posters/Poster';
import { PosterStatus } from './posters/PosterStatus';
import { registerAddress } from './posters/registerAddress';
import { postersForTerm, postersForWeek } from './posters/select';
import { defaultTermKey, LoadError, offeringInTerm, offeringLabel, termName, TermSelect } from './reports/shared';
import { PRINT_DOC_CLASS, PrintStyles, startPrint } from './rosters/print';

type Range = 'week' | 'term';

export default function Posters() {
  const mayMake = usePermission('publicity.edit');
  const mayApprove = usePermission('posters.approve');
  const canEdit = mayMake || mayApprove;
  const store = useStore();
  const settings = useSettings();
  const terms = useQuery('terms');
  const offerings = useQuery('offerings', { where: { status: 'published' } });
  const presenters = useQuery('presenters');
  const venues = useQuery('venues');
  const today = localISODate();
  const s = settings.data;
  const weekStartsOn = s?.weekStartsOn ?? 0;
  const coming = defaultEmailWeek(today, s?.communications.weeklyEmailDay ?? 0, weekStartsOn);

  const [range, setRange] = useState<Range>('week');
  const [weekDay, setWeekDay] = useState<string | null>(null);
  const [termChoice, setTermChoice] = useState<string | null>(null);
  const [theme, setTheme] = useState<PosterTheme>('plain');
  const [only, setOnly] = useState<ID | null>(null);
  const [printFailed, setPrintFailed] = useState(false);

  const kinds = s?.offeringKinds ?? [];
  const week = weekDay && isISODate(weekDay) ? weekContaining(weekDay, weekStartsOn) : coming;
  const termKey = termChoice ?? defaultTermKey(terms.data, s, today);
  const list: Offering[] = useMemo(() => (range === 'week'
    ? postersForWeek(offerings.data, kinds, week)
    : postersForTerm(offerings.data, kinds, o => offeringInTerm(o, termKey))),
  [range, offerings.data, kinds, week.start, week.end, termKey]);

  const presenterById = useMemo(() => new Map(presenters.data.map(p => [p.id, p])), [presenters.data]);
  const venueById = useMemo(() => new Map(venues.data.map(v => [v.id, v])), [venues.data]);
  const register = registerAddress(window.location, store.capabilities, s);
  const printed = only ? list.filter(o => o.id === only) : list;

  // After printing one poster, go back to printing them all.
  useEffect(() => {
    const reset = () => setOnly(null);
    window.addEventListener('afterprint', reset);
    return () => window.removeEventListener('afterprint', reset);
  }, []);

  const print = (id: ID | null) => {
    setOnly(id);
    // Let the page show just the chosen poster(s) before the print window opens.
    setTimeout(() => {
      setPrintFailed(!startPrint());
    }, 0);
  };

  if (!canEdit) {
    return (
      <div className="space-y-6">
        <PageHeader title="Posters" />
        <Notice tone="warning">Your account is not allowed to make posters. Ask an administrator if you need to.</Notice>
      </div>
    );
  }

  const loadError = settings.error ?? terms.error ?? offerings.error;
  const loading = settings.loading || terms.loading || offerings.loading;
  const posterProps = (o: Offering) => ({
    offering: o,
    org: s?.org ?? { name: '' },
    kindLabel: kinds.find(k => k.key === o.kind)?.label ?? o.kind,
    presenters: o.presenterIds.map(id => presenterById.get(id)).filter((p): p is NonNullable<typeof p> => !!p),
    venue: o.venueId ? venueById.get(o.venueId) : undefined,
    register,
    theme,
  });
  const what = range === 'week' ? `the week of ${weekLabel(week)}` : termName(terms.data, termKey);

  return (
    <div className="space-y-6">
      <PrintStyles size="letter portrait" margin="0" />
      <PosterFrameStyles />
      <PageHeader
        title="Posters"
        description="A poster for each one-off offering (lectures, workshops, trips and other single events), ready to print on US Letter paper."
        actions={list.length > 0 && (
          <button type="button" className="btn-primary" onClick={() => print(null)}>
            <Printer className="w-5 h-5" aria-hidden="true" />Print all {list.length} {list.length === 1 ? 'poster' : 'posters'}
          </button>
        )}
      />

      <div className="print:hidden space-y-3">
        <Notice tone="info" title="PDF files and printing">
          To make PDF files, press Print and choose “Save as PDF” (or “Microsoft Print to PDF”) as the printer. Each poster
          is one page. Sending posters to a print shop by email automatically will come in a later version of Schola.
        </Notice>
        {register.reason && <Notice tone="info">{register.reason}</Notice>}
        {s && !s.org.name.trim() && <Notice tone="info">The posters do not name your school yet. Add its name and phone number in Settings.</Notice>}
        {printFailed && (
          <p role="alert" className="field-error">Printing could not be started from this button. Use your browser's own Print command instead.</p>
        )}
      </div>

      {loadError && <LoadError what="the offerings" error={loadError} />}
      {loading && !loadError && <p role="status" className="text-base text-gray-800">Loading offerings…</p>}

      {!loading && !loadError && (
        <>
          <div className="card grid gap-4 md:grid-cols-3 print:hidden">
            <SelectField label="Posters for" value={range} onChange={e => { setRange(e.target.value as Range); setOnly(null); }}>
              <option value="week">One week</option>
              <option value="term">A whole term</option>
            </SelectField>
            {range === 'week' ? (
              <TextField
                label="Any day in the week"
                type="date"
                help={`Showing ${weekLabel(week)}. Starts as the coming week.`}
                value={weekDay ?? week.start}
                onChange={e => { setWeekDay(e.target.value); setOnly(null); }}
              />
            ) : (
              <TermSelect terms={terms.data} value={termKey} showNone={offerings.data.some(o => o.termId === null)}
                onChange={k => { setTermChoice(k); setOnly(null); }} />
            )}
            <SelectField label="Colors" value={theme} onChange={e => setTheme(e.target.value as PosterTheme)}
              help={theme === 'navy' ? 'If the colored band is missing on paper, turn on “Background graphics” in the print window.' : undefined}>
              {(Object.keys(POSTER_THEMES) as PosterTheme[]).map(k => <option key={k} value={k}>{POSTER_THEMES[k].label}</option>)}
            </SelectField>
          </div>

          {list.length === 0 ? (
            <EmptyState icon={<ImageIcon className="w-10 h-10" />} title={`No one-off offerings in ${what}`}>
              Posters are made for published offerings of a kind that does not repeat (set in Settings, “Kinds of offering”).
              Repeating courses appear in the weekly email instead.
            </EmptyState>
          ) : (
            <section aria-labelledby="poster-list-heading" className="space-y-4 print:hidden">
              <h2 id="poster-list-heading" className="text-xl font-semibold text-gray-900">
                {list.length} {list.length === 1 ? 'poster' : 'posters'} for {what}
                <span className="block text-base font-normal text-gray-700">Shown smaller than they print; on paper each fills a page.</span>
              </h2>
              <ul className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
                {list.map(o => (
                  <li key={o.id} className="space-y-2">
                    <div className="schola-poster-frame mx-auto bg-white shadow-lg border border-gray-300" aria-hidden="true">
                      <Poster {...posterProps(o)} />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-base font-semibold text-gray-900">{offeringLabel(o)}</p>
                      <button type="button" className="btn-secondary" onClick={() => print(o.id)} aria-label={`Print only the poster for ${o.title}`}>
                        <Printer className="w-5 h-5" aria-hidden="true" />Print this one
                      </button>
                    </div>
                    <PosterStatus offering={o} mayAsk={mayMake} mayApprove={mayApprove} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {printed.length > 0 && (
            <div className={`${PRINT_DOC_CLASS} hidden print:block`} data-testid="print-document">
              {printed.map(o => (
                <div key={o.id} className="schola-poster-frame">
                  <Poster {...posterProps(o)} />
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
