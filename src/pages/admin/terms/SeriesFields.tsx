import type { ReactNode } from 'react';
import type { OfferingKind, Term, TermSystem } from '../../../core/model';
import { validatePattern } from '../../../core/numbering';
import type { FieldErrors } from '../../../core/settingsRules';
import { seriesPreview, type SeriesDraft } from '../../../core/termTemplates';
import { CheckboxField, TextField } from '../../../ui';
import { WholeNumberField } from '../settings/fields';

export const PATTERN_HELP = (
  <>
    Type the text you want, with these parts in curly brackets: <code>{'{n}'}</code> the running number,{' '}
    <code>{'{n:00}'}</code> or <code>{'{n:000}'}</code> the number with 2 or 3 digits (05, 005),{' '}
    <code>{'{term.seq}'}</code> the term&apos;s number, <code>{'{term.code}'}</code> the term&apos;s code,{' '}
    <code>{'{yyyy}'}</code> or <code>{'{yy}'}</code> the year the term starts.
  </>
);

type PreviewTerm = Pick<Term, 'sequence' | 'code' | 'startDate'> & { name: string };

/** First and last numbers, kept current while the person types. */
export function SeriesPreview({ series, term }: { series: Pick<SeriesDraft, 'pattern' | 'start' | 'end'>; term: PreviewTerm | null }) {
  const p = seriesPreview(series, term);
  return (
    <div aria-live="polite" className="rounded-xl bg-gray-100 border border-gray-300 px-4 py-3 text-base">
      {'error' in p ? (
        <p className="text-gray-800">No preview yet: {p.error}</p>
      ) : (
        <p className="text-gray-900">
          {term ? <>In {term.name}: </> : <>Numbers: </>}
          first number <strong className="tabular-nums">{p.first || '(empty)'}</strong>
          {p.last === null ? <>, no upper limit</> : <>, last number <strong className="tabular-nums">{p.last || '(empty)'}</strong></>}
        </p>
      )}
    </div>
  );
}

/** Name, pattern, range, kinds and options of one numbering series, with a live preview. */
export function SeriesFields({ value, onChange, kinds, termSystem, previewTerm, errors = {}, warnings, showActive = true, idPrefix }: {
  value: SeriesDraft;
  onChange: (next: SeriesDraft) => void;
  kinds: readonly OfferingKind[];
  termSystem: TermSystem;
  previewTerm: PreviewTerm | null;
  errors?: FieldErrors;
  warnings?: ReactNode;
  showActive?: boolean;
  /** Distinguishes the labels of several series on one page, e.g. "Series 2". */
  idPrefix?: string;
}) {
  const set = (patch: Partial<SeriesDraft>) => onChange({ ...value, ...patch });
  const livePatternError = value.pattern ? validatePattern(value.pattern) : null;
  const label = (text: string) => (idPrefix ? `${idPrefix}: ${text}` : text);
  return (
    <div className="space-y-4">
      <TextField label={label('Name of the series')} help="For example Courses or One-time events." value={value.name}
        onChange={e => set({ name: e.target.value })} error={errors.name} />
      <TextField
        label={label('Pattern')}
        help={PATTERN_HELP}
        value={value.pattern}
        spellCheck={false}
        autoComplete="off"
        onChange={e => set({ pattern: e.target.value })}
        error={errors.pattern ?? livePatternError}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <WholeNumberField label={label('First number')} help="The value of {n} for the first offering." value={value.start}
          onValue={n => set({ start: n })} emptyValue={Number.NaN} error={errors.start} min={0} />
        <WholeNumberField label={label('Last number')} optional help="Leave empty for no upper limit." value={value.end}
          onValue={n => set({ end: n })} emptyValue={null} error={errors.end} min={0} />
      </div>
      <SeriesPreview series={value} term={previewTerm} />
      {warnings}
      <fieldset className="space-y-2">
        <legend className="field-label">{label('Use it for')}</legend>
        <p className="field-help">Tick the kinds of offering this series numbers. Tick none to use it for every kind.</p>
        {kinds.map(k => (
          <CheckboxField
            key={k.key}
            label={k.label}
            checked={value.kinds.includes(k.key)}
            onChange={e => set({ kinds: e.target.checked ? [...value.kinds, k.key] : value.kinds.filter(x => x !== k.key) })}
          />
        ))}
      </fieldset>
      <CheckboxField
        label={label('Start the numbers again in each term')}
        help={termSystem === 'none' ? 'Not available: your school does not use terms.' : 'Each term can then reuse the same numbers.'}
        checked={value.perTerm}
        disabled={termSystem === 'none' && !value.perTerm}
        onChange={e => set({ perTerm: e.target.checked })}
      />
      {errors.perTerm && <p className="field-error" role="alert">{errors.perTerm}</p>}
      {showActive && (
        <CheckboxField
          label={label('In use')}
          help="Series not in use are kept but do not suggest numbers."
          checked={value.active}
          onChange={e => set({ active: e.target.checked })}
        />
      )}
    </div>
  );
}
