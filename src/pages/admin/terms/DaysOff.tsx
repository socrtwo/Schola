/** The school's own days without classes, which the offering form and the catalog point out. */
import { useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import { dayOffProblem, daysOffOf } from '../../../core/holidays';
import { newId } from '../../../core/ids';
import { SETTINGS_ID, type DayOff, type Settings } from '../../../core/model';
import { useAuth, useStore } from '../../../core/react';
import { formatShortDate } from '../../../core/schedule';
import { localISODate } from '../../../core/text';
import { TextField } from '../../../ui';
import { useSaveWithConflict } from '../settings/saving';

export function DaysOff({ settings }: { settings: Settings }) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSaveWithConflict();
  const [name, setName] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = daysOffOf(settings);
  const today = localISODate();
  const coming = list.filter(d => (d.to ?? d.from) >= today);
  const past = list.length - coming.length;

  const put = async (next: DayOff[], summary: string) => {
    setBusy(true);
    const r = await save(() => store.collection('settings').update(SETTINGS_ID, { daysOff: next }, { expectedVersion: settings.version }), 'Saved.');
    setBusy(false);
    if (r.ok) await recordAudit(store, user, { action: 'settings', collection: 'settings', recordId: SETTINGS_ID, summary });
    else setProblem(r.conflict ? 'Someone else changed the settings at the same moment. The list below is theirs: try again.' : r.error ?? 'Nothing was saved.');
    return r.ok;
  };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    const day: DayOff = { id: newId(), name: name.trim(), from, to: to && to !== from ? to : null };
    const wrong = dayOffProblem(day);
    setProblem(wrong);
    if (wrong) return;
    if (await put([...list, day], `Added ${day.name} to the days without classes`)) { setName(''); setFrom(''); setTo(''); }
  };

  return (
    <section aria-labelledby="days-off-heading" className="space-y-4">
      <div>
        <h2 id="days-off-heading" className="text-xl font-bold text-gray-900">Days without classes</h2>
        <p className="text-base text-gray-800 mt-1">Breaks and closings of your own. When a class meets on one, the offering form and the catalog say so. Public holidays, Easter, Passover, Rosh Hashanah and Yom Kippur are known already.</p>
      </div>
      {coming.length > 0 && (
        <ul className="space-y-2">
          {coming.map(d => (
            <li key={d.id} className="card flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="text-base"><strong>{d.name}</strong>: {formatShortDate(d.from)}{d.to ? ` to ${formatShortDate(d.to)}` : ''}</span>
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => void put(list.filter(x => x.id !== d.id), `Took ${d.name} off the days without classes`)}>
                <Trash2 className="w-5 h-5" aria-hidden="true" /> Remove<span className="sr-only"> {d.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {past > 0 && <p className="text-base text-gray-700">{past === 1 ? 'One day has' : `${past} have`} passed and {past === 1 ? 'is' : 'are'} not shown.</p>}
      <form onSubmit={add} noValidate className="card space-y-3">
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label="Name" help="For example Spring break." value={name} onChange={e => setName(e.target.value)} autoComplete="off" />
          <TextField label="Day, or the first day" type="date" value={from} onChange={e => setFrom(e.target.value)} />
          <TextField label="Last day" optional type="date" value={to} onChange={e => setTo(e.target.value)} />
        </div>
        <p role="alert" className={problem ? 'field-error' : 'sr-only'}>{problem}</p>
        <button type="submit" className="btn-secondary" disabled={busy}><Plus className="w-5 h-5" aria-hidden="true" /> Add this day</button>
      </form>
    </section>
  );
}
