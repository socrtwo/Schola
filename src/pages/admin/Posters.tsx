/**
 * Posters (#/admin/posters): publicity.edit makes them and asks for approval;
 * posters.approve approves them. A poster can be printed either way: the
 * approval is shown, not enforced.
 *
 * One US Letter poster per one-off offering (kinds that do not recur:
 * lectures, workshops, trips…), for the coming week or a whole term, printed
 * all at once (one per page) or one at a time, or saved as PDF files
 * (posters/posterFiles.ts), or emailed to the print shop (mail/PrinterDialog.tsx).
 */
import { useEffect, useMemo, useState } from 'react';
import { Download, FolderArchive, Image as ImageIcon, Printer, Send } from 'lucide-react';
import { describeError } from '../../core/errors';
import type { ID, Offering } from '../../core/model';
import { usePermission, useQuery, useSettings, useStore } from '../../core/react';
import { weekContaining } from '../../core/schedule';
import { fileSlug, isISODate, localISODate } from '../../core/text';
import { defaultEmailWeek, weekLabel } from '../../core/weekly';
import { EmptyState, Notice, PageHeader, SelectField, TextField, useToast } from '../../ui';
import { PDF_TYPE, useSaveFile } from '../../ui/download';
import { PrinterDialog } from './mail/PrinterDialog';
import { Poster, POSTER_THEMES, PosterFrameStyles, type PosterTheme } from './posters/Poster';
import { posterFile, ZIP_TYPE } from './posters/posterFiles';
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
  const [making, setMaking] = useState<string | null>(null);
  const [toPrinter, setToPrinter] = useState(false);
  const saveFile = useSaveFile();
  const toast = useToast();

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
  const makeFile = async (which: Offering[], kind: 'one' | 'zip') => {
    const title = which.length === 1 ? `Poster for ${which[0].title}` : `Posters for ${what}`;
    const { bytes, missing } = await posterFile(store, which.map(posterProps), kind, title);
    return { name: `${fileSlug(title, 'posters')}.${kind === 'zip' ? 'zip' : 'pdf'}`, bytes, missing };
  };
  const sayMissing = (missing: number) => {
    if (missing) toast.error(`${missing === 1 ? 'One picture is' : `${missing} pictures are`} not in the file: it could not be opened, or its website does not let Schola copy it. Upload it on the offering's or presenter's page instead.`, 'Not complete.');
  };
  const savePdf = async (which: Offering[], kind: 'one' | 'zip') => {
    setMaking(which.length === 1 ? which[0].id : kind);
    try {
      const { name, bytes, missing } = await makeFile(which, kind);
      await saveFile(name, bytes, kind === 'zip' ? ZIP_TYPE : PDF_TYPE);
      sayMissing(missing);
    } catch (err) { toast.error(`The PDF could not be made: ${describeError(err)}`); }
    setMaking(null);
  };
  const what = range === 'week' ? `the week of ${weekLabel(week)}` : termName(terms.data, termKey);

  return (
    <div className="space-y-6">
      <PrintStyles size="letter portrait" margin="0" />
      <PosterFrameStyles />
      <PageHeader
        title="Posters"
        description="A poster for each one-off offering (lectures, workshops, trips and other single events), ready to print on US Letter paper."
        actions={list.length > 0 && (
          <>
            <button type="button" className="btn-primary" onClick={() => print(null)}>
              <Printer className="w-5 h-5" aria-hidden="true" />Print all {list.length} {list.length === 1 ? 'poster' : 'posters'}
            </button>
            <button type="button" className="btn-secondary" disabled={making !== null} onClick={() => void savePdf(list, 'one')}>
              <Download className="w-5 h-5" aria-hidden="true" />{making === 'one' ? 'Making the PDF…' : list.length === 1 ? 'Save it as a PDF' : 'Save all as one PDF'}
            </button>
            {list.length > 1 && (
              <button type="button" className="btn-secondary" disabled={making !== null} onClick={() => void savePdf(list, 'zip')}>
                <FolderArchive className="w-5 h-5" aria-hidden="true" />{making === 'zip' ? 'Making the PDFs…' : 'A PDF for each, in one zip file'}
              </button>
            )}
            {mayMake && (
              <button type="button" className="btn-secondary" onClick={() => setToPrinter(true)}>
                <Send className="w-5 h-5" aria-hidden="true" />Send to the printer…
              </button>
            )}
          </>
        )}
      />

      <div className="print:hidden space-y-3">
        <Notice tone="info" title="PDF files and printing">
          “Save all as one PDF” makes one file with a page for each poster, for this printer or a print shop. Each poster is
          one page of US Letter paper. You can also press Print and choose “Save as PDF” as the printer. “Send to the printer”
          emails that file to the print shop named in Settings, under Email.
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
                      <span className="flex flex-wrap gap-2">
                        <button type="button" className="btn-secondary" onClick={() => print(o.id)} aria-label={`Print only the poster for ${o.title}`}>
                          <Printer className="w-5 h-5" aria-hidden="true" />Print this one
                        </button>
                        <button type="button" className="btn-ghost" disabled={making !== null} onClick={() => void savePdf([o], 'one')} aria-label={`Save the poster for ${o.title} as a PDF`}>
                          <Download className="w-5 h-5" aria-hidden="true" />{making === o.id ? 'Making…' : 'PDF'}
                        </button>
                      </span>
                    </div>
                    <PosterStatus offering={o} mayAsk={mayMake} mayApprove={mayApprove} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {toPrinter && s && (
            <PrinterDialog what={list.length === 1 ? `the poster for ${list[0].title}` : `${list.length} posters for ${what}`} settings={s} onClose={() => setToPrinter(false)}
              file={async () => { const made = await makeFile(list, 'one'); sayMissing(made.missing); return made; }} />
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
