/** "Copy a whole term": many offerings to another term at once, as drafts, all of them or none. */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { recordAudit } from '../../../core/audit';
import { runAllOrNothing } from '../../../core/merge';
import type { NumberingSeries, Offering, Term } from '../../../core/model';
import { seriesForKind } from '../../../core/numbering';
import { useAuth, useStore } from '../../../core/react';
import { compareOfferingNumbers } from '../../../core/offeringGrid';
import { formatShortDate } from '../../../core/schedule';
import { normalizeName } from '../../../core/text';
import { compareTerms, termsByTime } from '../../../core/termOrder';
import { CheckboxField, Modal, Notice, SelectField, useSave } from '../../../ui';
import { offeringLabel } from './actions';
import { newNumbers, termCopies, weeksBetweenTerms, type NewNumber } from './copy';
import { changeOf, NumberPlaces, suggestedPlaces, type Places } from './NumberPlaces';

type Dates = 'shift' | 'tba';
type Numbers = 'series' | 'change';

export function CopyTermDialog({ terms, series, offerings, fromTermId, onClose, onCopied }: {
  terms: readonly Term[]; series: readonly NumberingSeries[]; offerings: readonly Offering[];
  /** The term on the screen. */
  fromTermId: string | null;
  onClose: () => void;
  onCopied: (termId: string) => void;
}) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const sorted = useMemo(() => termsByTime(terms), [terms]);
  const has = (id: string) => offerings.some(o => o.termId === id && o.status !== 'archived');
  const sources = sorted.filter(t => has(t.id));
  const [fromId, setFromId] = useState((sources.find(t => t.id === fromTermId) ?? sources.at(-1))?.id ?? '');
  const from = sorted.find(t => t.id === fromId) ?? null;
  const targets = sorted.filter(t => t.id !== fromId && t.status !== 'archived');
  const [chosenTo, setChosenTo] = useState('');
  // Never an earlier term by itself: that would hardly be meant.
  const to = targets.find(t => t.id === chosenTo) ?? targets.find(t => from && compareTerms(t, from) > 0) ?? null;
  const weeks = weeksBetweenTerms(from, to);
  const [wanted, setWanted] = useState<Dates>('shift');
  const dates: Dates = weeks === null ? 'tba' : wanted;

  const list = useMemo(() => offerings.filter(o => o.termId === fromId && o.status !== 'archived')
    .sort((a, b) => compareOfferingNumbers(a.number, b.number) || a.title.localeCompare(b.title)), [offerings, fromId]);
  const there = useMemo(() => new Set(offerings.filter(o => o.termId === to?.id && o.status !== 'archived').map(o => normalizeName(o.title))), [offerings, to]);
  const already = (o: Offering) => there.has(normalizeName(o.title));
  // Those that ran, unless they are in the other term already; anybody's own ticks come first.
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const ticked = (o: Offering) => ticks[`${to?.id}|${o.id}`] ?? (o.status !== 'cancelled' && !already(o));
  const chosen = list.filter(ticked);
  const tick = (os: readonly Offering[], on: boolean) => setTicks(t => ({ ...t, ...Object.fromEntries(os.map(o => [`${to?.id}|${o.id}`, on])) }));
  // Without a series for them the old numbers are all there is to go by.
  const hasSeries = list.some(o => seriesForKind(o.kind, series));
  const [wantedNumbers, setWantedNumbers] = useState<Numbers>('series');
  const how: Numbers = hasSeries ? wantedNumbers : 'change';
  // Marks belong to one pair of terms; another pair starts with its own proposal.
  const pair = `${fromId}|${to?.id}`;
  const [marks, setMarks] = useState<{ pair: string; places: Places } | null>(null);
  const places = useMemo(() => (marks?.pair === pair ? marks.places : from && to ? suggestedPlaces(list, from, to) : null), [marks, pair, list, from, to]);
  const change = how === 'change' && places && from && to ? changeOf(places, from, to) : null;
  const given = to ? newNumbers(chosen, to, series, offerings, change) : [];
  const numberOf = new Map(chosen.map((o, i) => [o.id, given[i]]));
  const unusable = given.filter(n => n?.problem).length;
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async () => {
    if (!to || !chosen.length || unusable) return;
    setSaving(true);
    setProblem(null);
    const out = await save(async () => {
      const copies = termCopies(chosen, to, series, offerings, dates === 'shift' ? weeks : null, change);
      await runAllOrNothing(store, async ops => { for (const c of copies) await ops.insert('offerings', c); });
      await recordAudit(store, user, { action: 'create', collection: 'offerings', summary: `Copied ${copies.length} ${copies.length === 1 ? 'offering' : 'offerings'} from ${from!.name} to ${to.name} as drafts.` });
      return copies.length;
    }, n => `Copied ${n} ${n === 1 ? 'offering' : 'offerings'} to ${to.name}. They are drafts until you publish them.`);
    setSaving(false);
    if (out.ok) { onCopied(to.id); onClose(); } else setProblem(out.error ?? 'Nothing was saved.');
  };

  return (
    <Modal title="Copy a whole term" onClose={onClose} dismissible={!saving} size="lg" footer={(
      <>
        <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
        {to && <button type="button" className="btn-primary" onClick={() => void submit()} disabled={saving || !chosen.length || unusable > 0}>{saving ? 'Copying…' : `Copy ${chosen.length} ${chosen.length === 1 ? 'offering' : 'offerings'}`}</button>}
      </>
    )}>
      {!from || !targets.length ? (
        <Notice title={from ? 'There is no other term to copy to.' : 'There is no term with offerings yet.'}>
          Add the next term first on <Link to="/admin/terms" className="underline font-semibold">Terms &amp; numbering</Link>, then come back.
        </Notice>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label="Copy from" value={fromId} onChange={e => setFromId(e.target.value)}>{sources.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</SelectField>
            <SelectField label="To" value={to?.id ?? ''} onChange={e => setChosenTo(e.target.value)}>{!to && <option value="">Choose a term</option>}{targets.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</SelectField>
          </div>
          {!to && <Notice title={`No term comes after ${from.name} yet.`}>Add it on <Link to="/admin/terms" className="underline font-semibold">Terms &amp; numbering</Link> and come back, or choose an earlier term.</Notice>}
          {to && <>
            <SelectField label="Meeting dates" value={dates} onChange={e => setWanted(e.target.value as Dates)}
              help={weeks === null ? 'The dates can be moved only when both terms have a first day.' : dates === 'shift' ? 'The days of the week stay the same. Dates to skip are not copied: add the new term’s holidays.' : undefined}>
              {weeks !== null && <option value="shift">Move them {Math.abs(weeks)} {Math.abs(weeks) === 1 ? 'week' : 'weeks'} {weeks >= 0 ? 'later' : 'earlier'}</option>}
              <option value="tba">To be announced: set them later</option>
            </SelectField>
            {hasSeries && (
              <SelectField label="Numbers" value={how} onChange={e => setWantedNumbers(e.target.value as Numbers)}>
                <option value="series">New ones from the numbering series</option>
                <option value="change">Keep them, change some characters</option>
              </SelectField>
            )}
            {how === 'change' && places && <NumberPlaces offerings={list} from={from} to={to} value={places} onChange={p => setMarks({ pair, places: p })} />}
            {unusable > 0 && (
              <Notice tone="warning" title={`${unusable} ${unusable === 1 ? 'number does' : 'numbers do'} not work like this.`}>Change other characters, or untick the offerings marked in red below.</Notice>
            )}
            <fieldset>
              <legend className="field-label">Which offerings</legend>
              <div className="flex flex-wrap gap-2 mb-3">
                <button type="button" className="btn-secondary" onClick={() => tick(list, true)}>Tick all</button>
                <button type="button" className="btn-secondary" onClick={() => tick(list, false)}>Tick none</button>
              </div>
              <div className="space-y-2">
                {list.map(o => (
                  <CheckboxField key={o.id} label={offeringLabel(o)} checked={ticked(o)} onChange={e => tick([o], e.target.checked)}
                    help={(
                      <>
                        <NumberNote note={numberOf.get(o.id)} old={o.number.trim()} term={to.name} />{' '}
                        {already(o) ? `${to.name} has one with this title already.` : o.status === 'cancelled' ? 'It was cancelled.' : null}
                      </>
                    )} />
                ))}
              </div>
            </fieldset>
            <Notice>
              The copies are drafts{to.startDate ? ` in ${to.name}, which starts on ${formatShortDate(to.startDate)}` : ''}. Registrations, payments, attendance and expenses are never copied.
            </Notice>
            {problem && <Notice tone="danger" title="Nothing was copied.">{problem}</Notice>}
          </>}
        </div>
      )}
    </Modal>
  );
}

/** Under an offering that is copied: the number it gets, or why that number cannot be used. */
function NumberNote({ note, old, term }: { note: NewNumber | undefined; old: string; term: string }) {
  if (!note) return null;
  const { number, problem, stays } = note;
  if (problem) {
    return (
      <span className="block font-semibold text-red-800">
        {problem === 'taken' ? `Number ${number} is taken in ${term}.` : problem === 'twice' ? `Number ${number} would be given twice.` : 'Nothing would be left of its number.'}
      </span>
    );
  }
  if (!number) return <span className="block">It has no number yet: enter one later.</span>;
  if (stays) return <span className="block">Has something else in that place and keeps number {number}.</span>;
  return <span className="block text-gray-900">{number === old ? `Keeps number ${number}.` : <>Becomes number <strong>{number}</strong>.</>}</span>;
}
