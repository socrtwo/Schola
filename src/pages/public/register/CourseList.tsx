/**
 * The registration list, with what was ticked and the way on always in sight
 * at the bottom of the screen: one table of the offerings that meet once (evening
 * lectures, performances…), headed by the lines that tick a whole group of
 * them, and one of the classes that meet more than once. Ticking is by row
 * (anywhere on it);
 * rows that are full, closed or already held cannot be ticked. On a phone the
 * number, date, fee and status stand under the title instead of in columns.
 */
import { useState, type MouseEvent, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import type { ID, OfferingKind } from '../../../core/model';
import { formatCents } from '../../../core/money';
import type { PublicDirectory } from '../../../core/publicRegistration';
import { canTick, passBlockedBy, passFee, passRows, passTitle, type ListRow, type RegistrationList } from '../../../core/directory';
import { priceFor } from '../../../core/registration';
import { firstSessionDate, formatShortDate, formatTime, sessionDates, shortSchedule } from '../../../core/schedule';
import { PolicyText } from '../../shared/registration/PolicyText';
import { priceText } from '../../shared/registration/text';
import { Artwork } from '../look';

interface Props {
  list: RegistrationList;
  kinds: readonly OfferingKind[];
  directory: PublicDirectory;
  isMember: boolean;
  ticked: readonly ID[];
  onTicked: (ids: ID[]) => void;
  /** Lines ticked that stand for a whole group. */
  passes: readonly ID[];
  onPasses: (ids: ID[]) => void;
  /** Ticked offerings of other terms, which are not in these tables. */
  elsewhere: number;
  /** The button that leads on. */
  next: ReactNode;
}

/** A list this long gets a box to find something in it. */
const LONG = 12;
/** A tap anywhere on a row ticks it; the title and the box do so by themselves. */
const onRow = (act: () => void) => (e: MouseEvent) => { if (!(e.target as Element).closest('label, input, a, button')) act(); };

const cell = 'px-2 wide:px-3 py-2 align-top border border-gray-300';
/** Around a tick box, so that a finger has 44px to aim at. */
const target = 'inline-flex items-center justify-center min-h-[44px] min-w-[44px] -my-2 cursor-pointer';
const HEAD = [
  { label: 'ID', className: 'narrow:hidden wide:w-20 text-left' },
  { label: 'Date', className: 'narrow:hidden wide:w-40 text-left' },
  { label: 'Title', className: 'text-left' },
  { label: 'Fee', className: 'narrow:hidden wide:w-24 text-right' },
  { label: 'Choose', className: 'w-[5.75rem] narrow:text-base wide:w-28 text-center' },
  { label: 'Enrollment status', className: 'narrow:hidden wide:w-36 text-left' },
];

function when(r: ListRow): string {
  const s = r.offering.schedule;
  if (s.kind === 'tba') return s.never ? 'No meetings' : 'To be announced';
  const days = sessionDates(s);
  if (days.length > 1) return `${days.length} days`;
  const day = firstSessionDate(s);
  return [day && formatShortDate(day), formatTime(s.start)].filter(Boolean).join(', ');
}

const count = (n: number) => `${n} ${n === 1 ? 'event' : 'events'}`;

function statusOf(r: ListRow): string {
  switch (r.state) {
    case 'held': return r.held?.status === 'waitlisted' ? `Waitlist, number ${r.held.position ?? '?'}` : 'Registered';
    case 'waitlist': return 'Full: waitlist';
    case 'full': return 'Full';
    case 'closed': return r.offering.window.status === 'not-yet-open' ? r.offering.window.message : 'Closed';
    case 'open': return '';
  }
}

export function CourseList({ list, kinds, directory, isMember, ticked, onTicked, passes, onPasses, elsewhere, next }: Props) {
  const [text, setText] = useState('');
  const all = [...list.events, ...list.classes];
  const usable = directory.passes.filter(p => all.some(r => p.kinds.includes(r.offering.kind)));
  const chosen = all.filter(r => canTick(r) && ticked.includes(r.offering.id));
  const total = chosen.filter(r => r.state === 'open').reduce((sum, r) => sum + priceFor(r.offering, isMember), 0);
  const highlighted = kinds.filter(k => k.highlight && all.some(r => r.offering.kind === k.key));

  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  /** What is ticked stays in sight whatever is looked for. */
  const found = (r: ListRow) => ticked.includes(r.offering.id)
    || words.every(w => `${r.offering.number} ${r.offering.title} ${r.offering.category} ${r.offering.presenterNames.join(' ')}`.toLowerCase().includes(w));
  const events = list.events.filter(found);
  const classes = list.classes.filter(found);

  const toggle = (r: ListRow) => {
    const on = ticked.includes(r.offering.id);
    onTicked(on ? ticked.filter(id => id !== r.offering.id) : [...ticked, r.offering.id]);
    // With one of its events taken out, a line no longer stands for "all" of them.
    if (on) onPasses(passes.filter(id => !usable.find(p => p.id === id)?.kinds.includes(r.offering.kind)));
  };
  const togglePass = (pass: PublicDirectory['passes'][number]) => {
    const ids = passRows(pass, all).map(r => r.offering.id);
    if (passes.includes(pass.id)) {
      onPasses(passes.filter(id => id !== pass.id));
      onTicked(ticked.filter(id => !ids.includes(id)));
    } else {
      onPasses([...passes, pass.id]);
      onTicked([...new Set([...ticked, ...ids])]);
    }
  };

  const row = (r: ListRow) => {
    const o = r.offering;
    const id = `course-${o.id}`;
    const status = statusOf(r);
    const off = !canTick(r);
    return (
      <tr key={o.id} onClick={off ? undefined : onRow(() => toggle(r))} className={`${off ? '' : 'cursor-pointer '}${off ? 'bg-gray-100 text-gray-600' : ticked.includes(o.id) ? 'bg-[var(--site-tint)]' : r.highlight ? 'bg-amber-50' : 'bg-white'} ${off ? '' : 'hover:bg-[var(--site-tint)]'}`}>
        <td className={`${cell} narrow:hidden font-semibold break-words`}>{o.number}</td>
        <td className={`${cell} narrow:hidden`}>{when(r)}</td>
        <td className={`${cell} break-words`}>
          <Artwork o={o} small className="narrow:hidden float-left w-[5.5rem] h-16 rounded-md mr-3" />
          <div className="wide:overflow-hidden">
            <label htmlFor={id} className={`font-semibold ${off ? '' : 'cursor-pointer'}`}><span className="wide:hidden">{o.number} · </span>{o.title}</label>
            <span className="block wide:hidden text-base">{o.schedule.kind === 'single' && <>{when(r)} · </>}<span className="font-semibold">{priceText(priceFor(o, isMember))}</span></span>
            {o.schedule.kind !== 'single' && <span className="block text-base">{shortSchedule(o.schedule)}</span>}
            {o.presenterNames.length > 0 && <span className="block text-base">{o.presenterNames.join(', ')}</span>}
            {status && <span className="block wide:hidden text-base font-semibold">{status}</span>}
          </div>
        </td>
        <td className={`${cell} narrow:hidden text-right tabular-nums whitespace-nowrap`}>{priceText(priceFor(o, isMember))}</td>
        <td className={`${cell} text-center`}>
          <label htmlFor={id} className={target}>
            <input id={id} type="checkbox" className="checkbox h-7 w-7" disabled={off} checked={r.state === 'held' || (!off && ticked.includes(o.id))} onChange={() => toggle(r)}
              aria-describedby={status ? `${id}-status` : undefined} />
          </label>
          <Artwork o={o} small className={`wide:hidden w-full h-14 mt-2 rounded-md ${off ? 'opacity-60' : ''}`} />
        </td>
        <td id={`${id}-status`} className={`${cell} narrow:hidden font-semibold`}>{status}</td>
      </tr>
    );
  };

  const table = (caption: string, rows: ListRow[], withPasses: boolean) => (
    <table className="w-full narrow:w-[calc(100%+1.5rem)] narrow:-mx-3 table-fixed border-collapse text-lg">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="bg-[var(--site-main)] text-white">{HEAD.map(h => <th key={h.label} scope="col" className={`${cell} ${h.className}`}>{h.label}</th>)}</tr>
      </thead>
      <tbody>
        {withPasses && words.length === 0 && usable.map(p => {
          const rowsOf = passRows(p, all);
          const other = passBlockedBy(p, usable, passes);
          const id = `pass-${p.id}`;
          const note = other ? `${other.number} is ticked` : rowsOf.length === 0 ? 'Nothing left to add' : '';
          return (
            <tr key={p.id} onClick={note ? undefined : onRow(() => togglePass(p))} className={`font-bold ${passes.includes(p.id) ? 'bg-[var(--site-tint)]' : 'bg-white'} ${note ? '' : 'cursor-pointer hover:bg-[var(--site-tint)]'}`}>
              <td className={`${cell} narrow:hidden`}>{p.number}</td>
              <td className={`${cell} narrow:hidden`}>{count(rowsOf.length)}</td>
              <td className={`${cell} break-words`}>
                <label htmlFor={id} className={note ? '' : 'cursor-pointer'}><span className="wide:hidden">{p.number} · </span>{passTitle(p, all.filter(r => p.kinds.includes(r.offering.kind)).length)}</label>
                <span className="block wide:hidden text-base">{count(rowsOf.length)} · {priceText(passFee(p, all, isMember))}</span>
                {note && <span className="block wide:hidden text-base">{note}</span>}
              </td>
              <td className={`${cell} narrow:hidden text-right tabular-nums whitespace-nowrap`}>{priceText(passFee(p, all, isMember))}</td>
              <td className={`${cell} text-center`}>
                <label htmlFor={id} className={target}>
                  <input id={id} type="checkbox" className="checkbox h-7 w-7" disabled={!!note} checked={passes.includes(p.id)} onChange={() => togglePass(p)} />
                </label>
              </td>
              <td className={`${cell} narrow:hidden`}>{note}</td>
            </tr>
          );
        })}
        {rows.map(row)}
      </tbody>
    </table>
  );

  if (all.length === 0) return <p className="text-lg">Nothing can be registered for at the moment.</p>;
  const both = list.events.length > 0 && list.classes.length > 0;
  const passesFirst = usable.length > 0;
  return (
    <div className="space-y-6">
      {all.length > LONG && (
        <div className="max-w-xl">
          <label htmlFor="list-search" className="label-lg">Find in the list</label>
          <div className="relative">
            <Search className="w-6 h-6 text-gray-600 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input id="list-search" type="search" className="input-lg pl-12" value={text} onChange={e => setText(e.target.value)} placeholder="Title, presenter or number" />
          </div>
          {words.length > 0 && <p role="status" className="mt-2 text-lg">{events.length + classes.length === 0 ? 'Nothing found.' : `Showing ${events.length + classes.length} of ${all.length}.`}</p>}
        </div>
      )}
      {highlighted.length > 0 && (
        <p className="text-lg"><span className="inline-block w-6 h-6 align-text-bottom mr-2 bg-amber-50 border border-gray-500" aria-hidden="true" />Rows in this color: {highlighted.map(k => k.label).join(', ')}.</p>
      )}
      {(events.length > 0 || (passesFirst && words.length === 0)) && (
        <section className="space-y-3">
          {both && <h2 className="text-2xl font-bold">Events</h2>}
          {table('Events', events, true)}
        </section>
      )}
      {classes.length > 0 && (
        <section className="space-y-3">
          {both && <h2 className="text-2xl font-bold">{directory.classesHeading?.trim() || 'Classes'}</h2>}
          {directory.classesNote?.trim() && <div className="bg-amber-50 border-2 border-amber-400 rounded-xl px-4 py-2"><PolicyText body={directory.classesNote} page /></div>}
          {table(directory.classesHeading?.trim() || 'Classes', classes, false)}
        </section>
      )}
      <div className="sticky bottom-0 z-30 -mx-4 sm:-mx-8 px-4 sm:px-8 pt-3 pb-[calc(0.75rem+var(--sab))] bg-white border-t-4 border-[var(--site-main)] shadow-[0_-6px_16px_rgb(0_0_0/.12)] flex items-center justify-between gap-3 print:hidden">
        <p className="text-lg leading-snug sm:text-xl font-bold" role="status">
          {chosen.length === 0 ? 'Nothing ticked yet.' : `${chosen.length} ticked: ${formatCents(total)}`}
          {elsewhere > 0 && <span className="block text-base font-normal">(and {elsewhere} in another term)</span>}
        </p>
        {next}
      </div>
    </div>
  );
}
