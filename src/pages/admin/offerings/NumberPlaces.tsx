/** Choosing which characters of the offering numbers change for another term, on a sample number. */
import { useId } from 'react';
import type { Offering, Term } from '../../../core/model';
import { charactersAt, runsOf, sampleNumber, suggestPlaces, termTexts, type NumberChange, type Run } from '../../../core/renumber';
import { SelectField, TextField } from '../../../ui';

/** What is on the screen. Whoever uses it turns it into a NumberChange with changeOf(). */
export interface Places {
  side: NumberChange['side'];
  marked: readonly number[];
  /** What was typed for a run; until then a proposal stands there. */
  typed: Readonly<Record<string, string>>;
  /** null: nothing is added there. */
  before: string | null;
  after: string | null;
}

export function suggestedPlaces(offerings: readonly Offering[], from: Term, to: Term): Places {
  const { side, places } = suggestPlaces(offerings.map(o => o.number), from, to);
  return { side, marked: places, typed: {}, before: null, after: null };
}

const keyOf = (r: Run) => `${r.at}+${r.length}`;

/** What a run becomes: what was typed, else the new term's code, year or number for the old one's, else what is there. */
function textOf(run: Run, places: Places, sample: string, from: Term, to: Term): string {
  const now = charactersAt(sample, run, places.side);
  return places.typed[keyOf(run)] ?? termTexts(from, to).find(t => t.was === now)?.is ?? now;
}

export function changeOf(places: Places, offerings: readonly Offering[], from: Term, to: Term): NumberChange {
  const sample = sampleNumber(offerings.map(o => o.number));
  return {
    side: places.side, before: places.before ?? '', after: places.after ?? '',
    runs: runsOf(places.marked, places.side).map(r => ({ ...r, to: textOf(r, places, sample, from, to) })),
  };
}

/** "Character 1", "Characters 2 and 3", "Last 2 characters". */
function runName({ at, length }: Run, side: NumberChange['side']): string {
  if (side === 'end' && at === 0) return length === 1 ? 'Last character' : `Last ${length} characters`;
  const which = length === 1 ? `Character ${at + 1}` : `Characters ${at + 1} ${length === 2 ? 'and' : 'to'} ${at + length}`;
  return side === 'start' ? which : `${which} from the end`;
}

export function NumberPlaces({ offerings, from, to, value, onChange }: {
  /** All offerings of the old term, so that the sample does not jump while they are ticked. */
  offerings: readonly Offering[]; from: Term; to: Term; value: Places; onChange: (v: Places) => void;
}) {
  const id = useId();
  const numbers = offerings.map(o => o.number.trim()).filter(Boolean);
  const sample = sampleNumber(numbers);
  const chars = [...sample];
  if (!chars.length) return <p className="text-base text-gray-900">These offerings have no numbers yet, so there is nothing to change.</p>;
  const differ = numbers.some(n => [...n].length !== chars.length);
  const marked = new Set(value.marked);
  const placeOf = (i: number) => (value.side === 'start' ? i : chars.length - 1 - i);
  const toggle = (place: number) => onChange({ ...value, marked: marked.has(place) ? value.marked.filter(p => p !== place) : [...value.marked, place] });
  const box = (on: boolean) => `min-w-[44px] min-h-[52px] px-2 rounded-lg border-2 font-semibold ${on ? 'bg-blue-700 border-blue-900 text-white underline underline-offset-4' : 'bg-white border-gray-500 text-gray-900 hover:bg-gray-50'}`;

  return (
    <div className="rounded-lg border border-gray-300 p-4 space-y-4">
      {differ && (
        <SelectField label="Count the characters from" value={value.side} onChange={e => onChange({ ...value, side: e.target.value as Places['side'], marked: [], typed: {} })}
          help="The numbers are not all equally long.">
          <option value="start">The beginning (to change a prefix)</option>
          <option value="end">The end (to change a suffix)</option>
        </SelectField>
      )}
      <div role="group" aria-labelledby={id}>
        <p id={id} className="field-label">Tap the characters that change, here in number {sample}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className={`${box(value.before !== null)} text-base`} aria-pressed={value.before !== null}
            onClick={() => onChange({ ...value, before: value.before === null ? '' : null })}>+ in front</button>
          {chars.map((c, i) => (
            <button key={i} type="button" className={`${box(marked.has(placeOf(i)))} text-2xl`} aria-pressed={marked.has(placeOf(i))}
              aria-label={`Character ${i + 1}: ${c.trim() || 'space'}`} onClick={() => toggle(placeOf(i))}>{c}</button>
          ))}
          <button type="button" className={`${box(value.after !== null)} text-base`} aria-pressed={value.after !== null}
            onClick={() => onChange({ ...value, after: value.after === null ? '' : null })}>+ at the end</button>
        </div>
        <p className="field-help mt-2 mb-0">All other characters stay the same.</p>
      </div>
      {(value.marked.length > 0 || value.before !== null || value.after !== null) && (
        <div className="grid gap-4 sm:grid-cols-2">
          {value.before !== null && <TextField label="Add in front" required={false} autoComplete="off" value={value.before} onChange={e => onChange({ ...value, before: e.target.value })} />}
          {runsOf(value.marked, value.side).map(r => (
            <TextField key={keyOf(r)} label={`${runName(r, value.side)} (now “${charactersAt(sample, r, value.side)}”) ${r.length === 1 ? 'becomes' : 'become'}`} required={false} autoComplete="off"
              value={textOf(r, value, sample, from, to)} onChange={e => onChange({ ...value, typed: { ...value.typed, [keyOf(r)]: e.target.value } })} />
          ))}
          {value.after !== null && <TextField label="Add at the end" required={false} autoComplete="off" value={value.after} onChange={e => onChange({ ...value, after: e.target.value })} />}
        </div>
      )}
    </div>
  );
}
