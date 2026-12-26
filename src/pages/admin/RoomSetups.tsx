/** Room setups (#/admin/rooms): how each room should be arranged and equipped, as a list to work from or print. */
import { useState } from 'react';
import { Armchair, Printer } from 'lucide-react';
import type { Offering, RoomLayout, RoomSetup } from '../../core/model';
import { usePermission, useQuery, useSettings } from '../../core/react';
import { COMMON_EQUIPMENT, LAYOUT_LABELS, SETUP_STATUS_LABELS, describeSetup, roomUses } from '../../core/rooms';
import { addDays, formatShortDate, formatTime, nextMeetingDay } from '../../core/schedule';
import { isISODate, localISODate } from '../../core/text';
import { CheckboxField, EmptyState, Notice, PageHeader, SelectField, TextAreaField, TextField } from '../../ui';
import { FormShell } from '../shared/forms/FormShell';
import { useRecordForm } from '../shared/forms/useRecordForm';
import { parseWhole } from './offerings/shared';
import { ExportButton, LoadError, offeringLabel, TableCard, TD, TH, useCsvExport } from './reports/shared';
import { PRINT_DOC_CLASS, PrintStyles, startPrint } from './rosters/print';

export default function RoomSetups() {
  const canEdit = usePermission('rooms.edit');
  const settings = useSettings();
  const offerings = useQuery('offerings');
  const venues = useQuery('venues');
  const sessions = useQuery('sessions', { where: { held: false } });
  const exportCsv = useCsvExport();
  const today = localISODate();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 27));
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [editing, setEditing] = useState<Offering | null>(null);
  const [printFailed, setPrintFailed] = useState(false);

  const valid = isISODate(from) && isISODate(to) && from <= to;
  const all = valid ? roomUses(offerings.data, venues.data, sessions.data, from, to) : [];
  const uses = all.filter(u => !onlyOpen || u.setup?.status !== 'confirmed' || u.calledOff);
  const time = (u: (typeof all)[number]) => (u.start ? `${formatTime(u.start)}${u.end ? ` to ${formatTime(u.end)}` : ''}` : 'Time not set');
  const title = `Room setups, ${valid ? `${formatShortDate(from)} to ${formatShortDate(to)}` : ''}`;
  const heads = ['Date', 'Time', 'Room', 'For', 'Setup', 'Ready by', 'Status'];
  const cells = (u: (typeof all)[number]) => [
    formatShortDate(u.date), time(u), u.venueName, offeringLabel(u.offering), describeSetup(u.setup) || 'Nothing written yet',
    u.setup?.readyBy ? formatTime(u.setup.readyBy) : '', u.calledOff ? 'CALLED OFF' : u.setup ? SETUP_STATUS_LABELS[u.setup.status] : '',
  ];
  const next = valid && all.length === 0 ? nextMeetingDay(offerings.data, to) : null;
  const error = offerings.error ?? venues.error ?? sessions.error;

  return (
    <div className="space-y-6">
      <PrintStyles size="letter landscape" />
      <PageHeader title="Room setups" description="What each room needs, day by day, for the people who prepare the rooms and the equipment."
        actions={uses.length > 0 && <button type="button" className="btn-primary" onClick={() => setPrintFailed(!startPrint())}><Printer className="w-5 h-5" aria-hidden="true" />Print the list</button>} />
      {printFailed && <p role="alert" className="field-error">Printing could not be started from this button. Use your browser's own Print command instead.</p>}
      {error && <LoadError what="the offerings" error={error} />}
      <div className="card grid gap-4 sm:grid-cols-2 lg:grid-cols-3 items-end">
        <TextField label="From" type="date" value={from} onChange={e => setFrom(e.target.value)} />
        <TextField label="To" type="date" value={to} onChange={e => setTo(e.target.value)} error={valid ? undefined : 'Choose a day on or after the first one.'} />
        <CheckboxField label="Only what is not confirmed" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} />
      </div>
      {offerings.loading ? <p role="status">Loading…</p> : uses.length === 0 ? (
        <EmptyState icon={<Armchair className="w-10 h-10" />} title="No meetings to prepare in these days"
          action={next && <button type="button" className="btn-secondary" onClick={() => { setFrom(next); setTo(addDays(next, 27)); }}>Go to the next meetings, from {formatShortDate(next)}</button>}>
          Choose other dates to see more.
        </EmptyState>
      ) : (
        <TableCard id="room-setups" title={title} description="A setup applies to every meeting of that offering."
          actions={<ExportButton onClick={() => exportCsv(`room-setups-${from}-to-${to}`, [heads, ...uses.map(u => [u.date, ...cells(u).slice(1)])])} />}>
          <table className="min-w-full">
            <caption className="sr-only">{title}</caption>
            <thead className="bg-gray-50"><tr>{['When', 'Room', 'For', 'Setup', 'Status'].map(h => <th key={h} scope="col" className={TH}>{h}</th>)}{canEdit && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
            <tbody className="divide-y divide-gray-200">
              {uses.map(u => (
                <tr key={`${u.offering.id}|${u.date}`}>
                  <td className={TD}><strong className="block whitespace-nowrap">{formatShortDate(u.date)}</strong>{time(u)}</td>
                  <td className={TD}>{u.venueName}</td>
                  <td data-main className={TD}>{offeringLabel(u.offering)}</td>
                  <td className={`${TD} min-w-[10rem] ${u.setup ? '' : 'text-amber-900 font-semibold'}`}>{describeSetup(u.setup) || 'Nothing written yet'}</td>
                  <td className={TD}>
                    {u.calledOff ? <strong>Called off</strong> : u.setup && SETUP_STATUS_LABELS[u.setup.status]}
                    {u.setup?.readyBy && !u.calledOff && <span className="block">Ready by {formatTime(u.setup.readyBy)}</span>}
                  </td>
                  {canEdit && <td className={TD}><button type="button" className="btn-secondary" onClick={() => setEditing(u.offering)}>{u.setup ? 'Change' : 'Write down'}<span className="sr-only"> the setup for {u.offering.title}</span></button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </TableCard>
      )}
      {uses.length > 0 && (
        <div className={`${PRINT_DOC_CLASS} hidden print:block`} data-testid="print-document">
          <h1 className="text-[16pt] font-bold">{settings.data?.org.name}</h1>
          <h2 className="text-[13pt] mb-2">{title}</h2>
          <table className="w-full border-collapse text-[10pt]">
            <thead><tr>{heads.map(h => <th key={h} className="border border-black p-1 text-left">{h}</th>)}</tr></thead>
            <tbody>{uses.map(u => <tr key={`${u.offering.id}|${u.date}`}>{cells(u).map((c, i) => <td key={heads[i]} className="border border-black p-1 align-top">{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
      {editing && <SetupForm offering={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

interface Draft { layout: RoomLayout; chairs: string; tables: string; equipment: string[]; other: string; instructions: string; readyBy: string; status: RoomSetup['status'] }

function SetupForm({ offering, onClose }: { offering: Offering; onClose: () => void }) {
  const common: readonly string[] = COMMON_EQUIPMENT;
  const number = (t: string) => (t.trim() ? parseWhole(t) : null);
  const f = useRecordForm<'offerings', Draft>({
    collection: 'offerings', noun: 'room setup', record: offering, nameOf: o => `the room setup for “${o.title}”`, onClose,
    draft: o => ({
      layout: o?.setup?.layout ?? 'rows', chairs: o?.setup?.chairs?.toString() ?? '', tables: o?.setup?.tables?.toString() ?? '',
      equipment: (o?.setup?.equipment ?? []).filter(x => common.includes(x)), other: (o?.setup?.equipment ?? []).filter(x => !common.includes(x)).join(', '),
      instructions: o?.setup?.instructions ?? '', readyBy: o?.setup?.readyBy ?? '', status: o?.setup?.status ?? 'planned',
    }),
    check: d => ({
      chairs: d.chairs.trim() && number(d.chairs) === null ? 'Enter a whole number, or leave it blank.' : undefined,
      tables: d.tables.trim() && number(d.tables) === null ? 'Enter a whole number, or leave it blank.' : undefined,
    }),
    build: d => ({
      setup: {
        layout: d.layout, chairs: number(d.chairs), tables: number(d.tables),
        equipment: [...d.equipment, ...d.other.split(',').map(x => x.trim()).filter(Boolean)],
        ...(d.instructions.trim() ? { instructions: d.instructions.trim() } : {}), readyBy: d.readyBy || null, status: d.status,
      },
    }),
  });
  const { d, set, text, errors } = f;
  return (
    <FormShell {...f.shell} title={`Room setup: ${offering.title}`}>
      <SelectField label="Arrangement" value={d.layout} onChange={text('layout')} data-autofocus>
        {(Object.keys(LAYOUT_LABELS) as RoomLayout[]).map(k => <option key={k} value={k}>{LAYOUT_LABELS[k]}</option>)}
      </SelectField>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <TextField label="Chairs" optional inputMode="numeric" value={d.chairs} onChange={text('chairs')} error={errors.chairs} />
        <TextField label="Tables" optional inputMode="numeric" value={d.tables} onChange={text('tables')} error={errors.tables} />
        <TextField label="Ready by" optional type="time" value={d.readyBy} onChange={text('readyBy')} />
      </div>
      <fieldset>
        <legend className="field-label">Equipment</legend>
        <div className="grid sm:grid-cols-2">
          {common.map(e => (
            <CheckboxField key={e} label={e} checked={d.equipment.includes(e)}
              onChange={ev => set('equipment', ev.target.checked ? [...d.equipment, e] : d.equipment.filter(x => x !== e))} />
          ))}
        </div>
      </fieldset>
      <TextField label="Other equipment" optional value={d.other} onChange={text('other')} help="Separate several things with commas." />
      <TextAreaField label="Instructions" optional rows={3} value={d.instructions} onChange={text('instructions')} />
      <SelectField label="Where it stands" value={d.status} onChange={text('status')}>
        {(Object.keys(SETUP_STATUS_LABELS) as RoomSetup['status'][]).map(k => <option key={k} value={k}>{SETUP_STATUS_LABELS[k]}</option>)}
      </SelectField>
      <Notice>This applies to every meeting of this offering.</Notice>
    </FormShell>
  );
}
