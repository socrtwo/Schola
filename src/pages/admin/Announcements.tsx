/** Mealtime announcements (#/admin/announcements): text to read aloud about the coming program. */
import { useState } from 'react';
import { Copy, Megaphone, Printer } from 'lucide-react';
import { announcements } from '../../core/announcements';
import { useQuery, useSettings } from '../../core/react';
import { addDays, formatShortDate } from '../../core/schedule';
import { isISODate, localISODate } from '../../core/text';
import { EmptyState, PageHeader, SelectField, TextField, useToast } from '../../ui';
import { LoadError } from './reports/shared';
import { PRINT_DOC_CLASS, PrintStyles, startPrint } from './rosters/print';

export default function Announcements() {
  const toast = useToast();
  const settings = useSettings();
  const offerings = useQuery('offerings', { where: { status: 'published' } });
  const presenters = useQuery('presenters');
  const venues = useQuery('venues');
  const sessions = useQuery('sessions', { where: { held: false } });
  const today = localISODate();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [part, setPart] = useState('');
  const valid = isISODate(from) && isISODate(to) && from <= to;
  const error = offerings.error ?? sessions.error ?? settings.error;
  const list = valid && settings.data ? announcements({
    offerings: offerings.data, presenters: presenters.data, venues: venues.data, sessions: sessions.data, org: settings.data.org, from, to, today, startingFrom: part || null,
  }) : [];
  const copy = async () => {
    try { await navigator.clipboard.writeText(list.map(a => a.text).join('\n\n')); toast.success('Copied. Paste it into an email or a document.'); }
    catch { toast.error('This device did not allow copying. Select the text and copy it yourself, or print it.'); }
  };
  return (
    <div className="space-y-6">
      <PrintStyles size="letter portrait" />
      <PageHeader title="Mealtime announcements" description="Short texts to read aloud, for example in the dining rooms before an evening program."
        actions={list.length > 0 && <>
          <button type="button" className="btn-secondary" onClick={() => void copy()}><Copy className="w-5 h-5" aria-hidden="true" />Copy the text</button>
          <button type="button" className="btn-primary" onClick={() => { if (!startPrint()) toast.error("Printing could not be started. Use your browser's own Print command."); }}><Printer className="w-5 h-5" aria-hidden="true" />Print in large type</button>
        </>} />
      {error && <LoadError what="the program" error={error} />}
      <div className="card grid gap-4 sm:grid-cols-3">
        <TextField label="From" type="date" value={from} onChange={e => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} />
        <TextField label="To" type="date" value={to} onChange={e => setTo(e.target.value)} error={valid ? undefined : 'Choose a day on or after the first one.'} />
        <SelectField label="Which programs" value={part} onChange={e => setPart(e.target.value)}>
          <option value="">All day</option>
          <option value="12:00">From noon on</option>
          <option value="17:00">Evening only (from 5 PM)</option>
        </SelectField>
      </div>
      {offerings.loading || settings.loading ? <p role="status">Loading…</p> : list.length === 0 ? (
        <EmptyState icon={<Megaphone className="w-10 h-10" />} title="Nothing to announce for these days"
          action={<button type="button" className="btn-secondary" onClick={() => { setTo(addDays(isISODate(from) ? from : today, 6)); setPart(''); }}>Show the whole week</button>} />
      ) : (
        <ul className="space-y-4">
          {list.map(a => (
            <li key={`${a.offeringId}|${a.date}`} className={`card ${a.calledOff ? 'border-amber-400 bg-amber-50' : ''}`}>
              <h2 className="text-base font-semibold text-gray-700">{formatShortDate(a.date)}{a.calledOff ? ' · called off' : ''}</h2>
              <p className="text-xl leading-relaxed">{a.text}</p>
            </li>
          ))}
        </ul>
      )}
      {list.length > 0 && (
        <div className={`${PRINT_DOC_CLASS} hidden print:block`} data-testid="print-document">
          {list.map(a => <p key={`${a.offeringId}|${a.date}`} className="print-keep text-[20pt] leading-relaxed mb-6">{a.text}</p>)}
        </div>
      )}
    </div>
  );
}
