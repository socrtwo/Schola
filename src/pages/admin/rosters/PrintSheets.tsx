import { useId, useMemo, useState } from 'react';
import { Plus, Printer, X } from 'lucide-react';
import type { CustomFieldDef, ID, ISODate, Offering, Presenter, Venue } from '../../../core/model';
import { sessionDates } from '../../../core/schedule';
import { CheckboxField, Notice, SelectField, TextField } from '../../../ui';
import { byNumber, LoadError, offeringLabel } from '../reports/shared';
import { longDate } from './AttendanceForm';
import { PRINT_DOC_CLASS, PrintStyles, startPrint } from './print';
import { SignInSheet } from './SignInSheet';
import { useRosters } from './useRosters';

type Scope = 'meeting' | 'choose' | 'offering' | 'term';

interface Props {
  orgName: string;
  termLabel: string;
  offering: Offering;
  date: ISODate | null;
  /** Offerings in the chosen term that this user may see (for "the whole term"). */
  termOfferings: readonly Offering[];
  presenters: readonly Presenter[];
  venues: readonly Venue[];
  customFields: readonly CustomFieldDef[] | undefined;
  canViewContact: boolean;
  orientation: 'portrait' | 'landscape';
  onOrientation: (o: 'portrait' | 'landscape') => void;
  extraColumns: readonly string[];
  onExtraColumns: (cols: string[]) => void;
}

interface Sheet { offering: Offering; date: ISODate | null }

/** Many sheets is fine, but say so before someone prints a ream by accident. */
const MANY_SHEETS = 40;

export function placeText(o: Offering, venues: ReadonlyMap<ID, Venue>): string {
  const v = o.venueId ? venues.get(o.venueId) : undefined;
  return [v ? [v.name, v.room].filter(Boolean).join(', ') : '', o.locationNote?.trim()].filter(Boolean).join(' — ');
}

/**
 * Choose which sign-in sheets to print (this meeting, some meetings, every
 * meeting of this offering, or every meeting of every offering in the term),
 * how they look, and print them: one sheet per page.
 */
export function PrintSheets(props: Props) {
  const { offering, date, termOfferings, canViewContact, orientation, extraColumns } = props;
  const id = useId();
  const [scope, setScope] = useState<Scope>('meeting');
  const [chosen, setChosen] = useState<ISODate[]>(date ? [date] : []);
  const [includeContact, setIncludeContact] = useState(false);
  const [includeWaitlist, setIncludeWaitlist] = useState(false);
  const [walkInLines, setWalkInLines] = useState(5);
  const [newColumn, setNewColumn] = useState('');
  const [columnError, setColumnError] = useState<string | null>(null);
  const [printFailed, setPrintFailed] = useState(false);

  const dates = sessionDates(offering.schedule);
  const termPublished = useMemo(() => termOfferings.filter(o => o.status === 'published').sort(byNumber), [termOfferings]);
  const termSheetCount = termPublished.reduce((n, o) => n + Math.max(1, sessionDates(o.schedule).length), 0);

  const sheets: Sheet[] = useMemo(() => {
    switch (scope) {
      case 'meeting': return [{ offering, date }];
      case 'choose': return [...chosen].sort().map(d => ({ offering, date: d }));
      case 'offering': return dates.length ? dates.map(d => ({ offering, date: d })) : [{ offering, date: null }];
      case 'term': return termPublished.flatMap((o): Sheet[] => {
        const ds = sessionDates(o.schedule);
        return ds.length ? ds.map(d => ({ offering: o, date: d })) : [{ offering: o, date: null }];
      });
    }
  }, [scope, offering, date, chosen, dates.join(','), termPublished]);

  const offeringIds = useMemo(() => [...new Set(sheets.map(s => s.offering.id))].sort(), [sheets]);
  const data = useRosters(offeringIds, { canViewContact, customFields: props.customFields });
  const presenterById = useMemo(() => new Map(props.presenters.map(p => [p.id, p])), [props.presenters]);
  const venueById = useMemo(() => new Map(props.venues.map(v => [v.id, v])), [props.venues]);

  const addColumn = () => {
    const name = newColumn.trim();
    if (!name) { setColumnError('Type a heading for the new column, such as “Paid” or “Lunch”.'); return; }
    if (extraColumns.some(c => c.toLowerCase() === name.toLowerCase())) { setColumnError(`There is already a column called “${name}”.`); return; }
    if (name.length > 30) { setColumnError('Keep the heading short: 30 letters or fewer.'); return; }
    props.onExtraColumns([...extraColumns, name]);
    setNewColumn('');
    setColumnError(null);
  };

  const sheetProps = (s: Sheet) => {
    const all = sessionDates(s.offering.schedule);
    const n = s.date ? all.indexOf(s.date) + 1 : 0;
    return {
      orgName: props.orgName,
      offering: s.offering,
      date: s.date,
      meeting: n > 0 && all.length > 1 ? { number: n, of: all.length } : null,
      presenterNames: s.offering.presenterIds.map(pid => presenterById.get(pid)?.name).filter((x): x is string => !!x),
      place: placeText(s.offering, venueById),
      roster: data.rosters.get(s.offering.id)!,
      includeContact: includeContact && canViewContact,
      includeWaitlist,
      extraColumns,
      walkInLines,
    };
  };

  const ready = !data.loading && sheets.every(s => data.rosters.has(s.offering.id));
  const nothingChosen = scope === 'choose' && chosen.length === 0;

  return (
    <div className="space-y-6">
      <PrintStyles size={`letter ${orientation}`} margin="0.5in" />

      <section className="card space-y-5 print:hidden" aria-labelledby={`${id}-heading`}>
        <h2 id={`${id}-heading`} className="text-xl font-semibold text-gray-900">Print sign-in sheets</h2>

        <fieldset>
          <legend className="field-label">Which sheets?</legend>
          <div className="space-y-1">
            {([
              ['meeting', date ? `This meeting only (${longDate(date)})` : 'One sheet with the date left blank'],
              ['choose', 'Meetings I choose'],
              ['offering', `Every meeting of ${offeringLabel(offering)} (${Math.max(1, dates.length)} ${Math.max(1, dates.length) === 1 ? 'sheet' : 'sheets'})`],
              ['term', `Every meeting of every offering in ${props.termLabel} (${termSheetCount} ${termSheetCount === 1 ? 'sheet' : 'sheets'})`],
            ] as [Scope, string][]).map(([value, label]) => (
              <label key={value} className="flex items-center gap-3 min-h-[44px] text-base cursor-pointer">
                <input type="radio" className="checkbox rounded-full" name={`${id}-scope`} value={value} checked={scope === value}
                  onChange={() => setScope(value)} disabled={value === 'choose' && dates.length === 0} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>

        {scope === 'choose' && (
          <fieldset className="border border-gray-300 rounded-xl p-4">
            <legend className="field-label px-1">Meetings to print</legend>
            <div className="grid gap-1 sm:grid-cols-2">
              {dates.map(d => (
                <CheckboxField key={d} label={longDate(d)} checked={chosen.includes(d)}
                  onChange={e => setChosen(list => (e.target.checked ? [...list, d] : list.filter(x => x !== d)))} />
              ))}
            </div>
          </fieldset>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <SelectField label="Paper direction" help="Sideways gives more room when there are many columns. Remembered on this device."
            value={orientation} onChange={e => props.onOrientation(e.target.value === 'portrait' ? 'portrait' : 'landscape')}>
            <option value="portrait">Upright (portrait), US Letter</option>
            <option value="landscape">Sideways (landscape), US Letter</option>
          </SelectField>
          <SelectField label="Blank lines for walk-ins" value={String(walkInLines)} onChange={e => setWalkInLines(Number(e.target.value))}>
            {[0, 5, 10, 15].map(n => <option key={n} value={n}>{n === 0 ? 'None' : n}</option>)}
          </SelectField>
        </div>

        <div className="space-y-3">
          {canViewContact && (
            <CheckboxField
              label="Print addresses, phone numbers and email addresses"
              help="Leave this off for sheets passed around the room: everyone who signs could read them."
              checked={includeContact}
              onChange={e => setIncludeContact(e.target.checked)}
            />
          )}
          <CheckboxField label="Also print the waitlist" checked={includeWaitlist} onChange={e => setIncludeWaitlist(e.target.checked)} />
        </div>

        <div className="border-t border-gray-200 pt-4 space-y-3">
          <h3 className="text-lg font-semibold text-gray-900">Extra blank columns</h3>
          <p className="text-base text-gray-800">
            Add empty columns to fill in by hand, such as “Paid” or “Lunch”. They are remembered on this device
            and also added to the class list download.
            {props.customFields?.some(f => f.onAttendanceSheet) && ' Columns chosen in Settings (custom fields) are printed as well.'}
          </p>
          {extraColumns.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Extra blank columns">
              {extraColumns.map(c => (
                <li key={c} className="inline-flex items-center gap-1 rounded-full border border-gray-400 bg-gray-50 pl-4 pr-1 text-base">
                  {c}
                  <button type="button" className="p-2 rounded-full hover:bg-gray-200 min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
                    onClick={() => props.onExtraColumns(extraColumns.filter(x => x !== c))} aria-label={`Remove the “${c}” column`}>
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); addColumn(); }} noValidate>
            <TextField label="New column heading" optional value={newColumn} onChange={e => { setNewColumn(e.target.value); setColumnError(null); }}
              error={columnError} className="min-w-[min(100%,16rem)]" autoComplete="off" />
            <button type="submit" className="btn-secondary mb-0.5"><Plus className="w-5 h-5" aria-hidden="true" />Add column</button>
          </form>
        </div>

        <div className="border-t border-gray-200 pt-4 space-y-3">
          {nothingChosen ? (
            <p className="text-base text-gray-900">Tick at least one meeting above to print.</p>
          ) : (
            <p className="text-base text-gray-900" aria-live="polite">
              {sheets.length} {sheets.length === 1 ? 'sheet' : 'sheets'} will print, each starting on a new page.
              In the print window, choose the same paper direction ({orientation === 'portrait' ? 'portrait' : 'landscape'}).
            </p>
          )}
          {sheets.length > MANY_SHEETS && (
            <Notice tone="warning">That is a lot of paper: {sheets.length} sheets. Check the choice above before printing.</Notice>
          )}
          {data.error && <LoadError what="the class lists" error={data.error} />}
          <button type="button" className="btn-primary text-lg px-6" disabled={!ready || nothingChosen || !!data.error}
            onClick={() => setPrintFailed(!startPrint())}>
            <Printer className="w-5 h-5" aria-hidden="true" />{ready ? 'Print sheets' : 'Getting the sheets ready…'}
          </button>
          {printFailed && (
            <p role="alert" className="field-error">Printing could not be started from this button. Use your browser's own Print command instead.</p>
          )}
        </div>
      </section>

      {ready && !nothingChosen && sheets.length > 0 && (
        <section className="print:hidden space-y-2" aria-labelledby={`${id}-preview`}>
          <h2 id={`${id}-preview`} className="text-lg font-semibold text-gray-900">
            Preview of the first sheet<span className="font-normal text-gray-700"> — on paper it fills the page</span>
          </h2>
          <div className="bg-white border border-gray-400 shadow-sm p-6 overflow-x-auto" aria-hidden="true">
            <SignInSheet {...sheetProps(sheets[0])} />
          </div>
        </section>
      )}

      {ready && !nothingChosen && (
        <div className={`${PRINT_DOC_CLASS} hidden print:block`} data-testid="print-document">
          {sheets.map(s => <SignInSheet key={`${s.offering.id}|${s.date ?? 'blank'}`} {...sheetProps(s)} />)}
        </div>
      )}
    </div>
  );
}
