import { Plus, Trash2 } from 'lucide-react';
import { newId } from '../../../core/ids';
import type { RegistrationRules, TermSystem } from '../../../core/model';
import { formatShortDate } from '../../../core/schedule';
import {
  applyDeadlineMode, defaultStartYear, nextTermDraft, NUMBERING_PRESETS, seriesOverlaps, TERM_SYSTEMS,
  type QuarterNaming,
} from '../../../core/termTemplates';
import { CheckboxField, Notice, SelectField } from '../../../ui';
import { KindsCategoriesEditor } from '../../admin/settings/KindsCategoriesEditor';
import { RegistrationRulesFields } from '../../admin/settings/RegistrationRulesFields';
import { RadioGroup, WholeNumberField } from '../../admin/settings/fields';
import { SeriesFields } from '../../admin/terms/SeriesFields';
import { TermFields } from '../../admin/terms/TermFields';
import {
  generateSeries, generateTerms, withStatuses, type NumberingChoice, type SeriesRow, type WizardDraft,
} from '../wizardDraft';
import { rowErrors, type StepProps } from './types';

// ── Step 4: terms ────────────────────────────────────────────────────────────

export function TermsStep({ draft, update, errors, ctx }: StepProps) {
  const existing = ctx.existingTerms;
  const showRows = draft.termSystem !== 'none' && (draft.addTerms || existing.length === 0);

  /** New choices for the system, year, naming or count: suggest the terms again. */
  const rechoose = (patch: Partial<WizardDraft>) => update(d => {
    const n: WizardDraft = { ...d, ...patch };
    const g = generateTerms(n, existing, ctx.today);
    const keepCurrent = !!n.currentTermId && existing.some(t => t.id === n.currentTermId);
    let next: WizardDraft = {
      ...n,
      terms: g.terms,
      currentTermId: n.termSystem === 'none' ? null : keepCurrent ? n.currentTermId : g.currentTermId,
      addTerms: existing.length === 0 ? n.termSystem !== 'none' : n.addTerms,
      registration: n.termSystem === 'none' && n.registration.deadlineMode === 'term'
        ? { ...n.registration, deadlineMode: 'none' } : n.registration,
    };
    if (!next.seriesEdited) {
      const choice: NumberingChoice = next.termSystem === 'none' && next.numbering === 'keese' ? 'running' : next.numbering;
      next = { ...next, numbering: choice, series: generateSeries(choice, next) };
    }
    return next;
  });

  const setRow = (id: string, values: Partial<WizardDraft['terms'][number]>) =>
    update(d => ({ ...d, terms: d.terms.map(t => (t.id === id ? { ...t, ...values } : t)) }));

  const addRow = () => update(d => {
    const next = nextTermDraft(d.termSystem, [...existing, ...d.terms], {
      deadlineMode: d.registration.deadlineMode, quarterNaming: d.quarterNaming, today: ctx.today,
    });
    return next ? { ...d, terms: [...d.terms, { ...next, id: newId() }] } : d;
  });

  const removeRow = (id: string) => update(d => {
    const terms = d.terms.filter(t => t.id !== id);
    return { ...d, terms, currentTermId: d.currentTermId === id ? (terms[0]?.id ?? null) : d.currentTermId };
  });

  const baseYear = defaultStartYear(draft.termSystem, ctx.today);
  const years = [...new Set([baseYear - 1, baseYear, baseYear + 1, baseYear + 2, draft.startYear])].sort();
  const choosable = [...existing.filter(t => t.status !== 'archived'), ...(showRows ? draft.terms : [])];

  return (
    <div className="space-y-6">
      {existing.length > 0 && (
        <Notice title={`Your school already has ${existing.length} term${existing.length === 1 ? '' : 's'}`}>
          {existing.map(t => t.name).join(', ')}. {existing.length === 1 ? 'It is' : 'They are'} kept as {existing.length === 1 ? 'it is' : 'they are'}.
          <div className="mt-2">
            <CheckboxField
              label="Also add the suggested terms below"
              checked={draft.addTerms}
              onChange={e => update({ addTerms: e.target.checked })}
            />
          </div>
        </Notice>
      )}
      <RadioGroup<TermSystem>
        legend="How is your school year divided?"
        name="termSystem"
        value={draft.termSystem}
        onChange={termSystem => rechoose({ termSystem, startYear: defaultStartYear(termSystem, ctx.today) })}
        options={TERM_SYSTEMS.map(s => ({ value: s.id, label: s.label, description: s.description }))}
      />
      {draft.termSystem === 'quarters' && (
        <RadioGroup<QuarterNaming>
          legend="What do you call the quarters?"
          name="quarterNaming"
          value={draft.quarterNaming}
          onChange={quarterNaming => rechoose({ quarterNaming })}
          options={[
            { value: 'numbered', label: 'Q1, Q2, Q3 and Q4' },
            { value: 'seasonal', label: 'Winter, Spring, Summer and Fall' },
          ]}
        />
      )}
      {draft.termSystem === 'custom' && (
        <WholeNumberField
          key={`count-${draft.termSystem}`}
          label="How many terms are there in a year?"
          help="From 1 to 12. You can name them and change their dates below."
          value={draft.customCount}
          onValue={n => { if (Number.isInteger(n) && n >= 1 && n <= 12) rechoose({ customCount: n }); }}
          emptyValue={Number.NaN}
          min={1}
        />
      )}
      {draft.termSystem !== 'none' && (
        <SelectField
          label="Year your first term starts"
          help={draft.termSystem === 'quarters' ? 'The calendar year of the first quarter.' : 'The school year begins in the Fall of this year.'}
          value={String(draft.startYear)}
          onChange={e => rechoose({ startYear: Number(e.target.value) })}
        >
          {years.map(y => <option key={y} value={y}>{y}</option>)}
        </SelectField>
      )}
      {draft.termSystem === 'none' && (
        <Notice>
          Offerings will not be grouped into terms, and registration runs all year. Deadlines can still be set for each
          offering on the registration step.
        </Notice>
      )}

      {showRows && (
        <section aria-labelledby="suggested-terms" className="space-y-4">
          <h3 id="suggested-terms" className="text-xl font-semibold text-gray-900">Suggested terms</h3>
          <p className="text-base text-gray-800">
            Check the names and dates, and change anything that is different at your school. Changing the choices above
            suggests the terms again.
          </p>
          {errors.list && <p role="alert" className="field-error">{errors.list}</p>}
          <ol className="space-y-4">
            {draft.terms.map((t, i) => (
              <li key={t.id} className="border-2 border-gray-300 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-lg font-semibold text-gray-900">Term {i + 1}{t.name ? `: ${t.name}` : ''}</h4>
                  <button type="button" className="btn-secondary" onClick={() => removeRow(t.id)}>
                    <Trash2 className="w-5 h-5" aria-hidden="true" /> Remove{' '}<span className="sr-only">term {i + 1}</span>
                  </button>
                </div>
                <TermFields
                  value={t}
                  onChange={v => setRow(t.id, v)}
                  errors={rowErrors(errors, i)}
                  deadlineMode={draft.registration.deadlineMode}
                  labelPrefix={`Term ${i + 1}`}
                  showStatus={false}
                  showNotes={false}
                />
              </li>
            ))}
          </ol>
          <button type="button" className="btn-secondary" onClick={addRow}>
            <Plus className="w-5 h-5" aria-hidden="true" /> Add another term
          </button>
        </section>
      )}

      {draft.termSystem !== 'none' && choosable.length > 0 && (
        <SelectField
          label="Which term is the current term?"
          help="Screens show the current term first. You can change it later on the Terms page."
          value={draft.currentTermId ?? ''}
          onChange={e => update(d => {
            const currentTermId = e.target.value || null;
            return { ...d, currentTermId, terms: withStatuses(d.terms, currentTermId, ctx.today) };
          })}
        >
          <option value="">No current term</option>
          {choosable.map(t => <option key={t.id} value={t.id}>{t.name || '(no name yet)'}</option>)}
        </SelectField>
      )}
    </div>
  );
}

// ── Step 5: numbering ────────────────────────────────────────────────────────

export function NumberingStep({ draft, update, errors, ctx }: StepProps) {
  const noTerms = draft.termSystem === 'none';
  const allTerms = [...ctx.existingTerms, ...(draft.addTerms ? draft.terms : [])];
  const t = allTerms.find(x => x.id === draft.currentTermId) ?? allTerms[0] ?? null;
  const previewTerm = noTerms || !t ? null : { name: t.name, sequence: t.sequence, code: t.code, startDate: t.startDate };

  const choose = (numbering: NumberingChoice) => update(d => ({ ...d, numbering, series: generateSeries(numbering, d), seriesEdited: false }));
  const setRow = (id: string, s: Omit<SeriesRow, 'id'>) =>
    update(d => ({ ...d, series: d.series.map(x => (x.id === id ? { ...s, id } : x)), seriesEdited: true }));
  const removeRow = (id: string) => update(d => ({ ...d, series: d.series.filter(x => x.id !== id), seriesEdited: true }));
  const addRow = () => update(d => ({
    ...d, seriesEdited: true,
    series: [...d.series, { id: newId(), name: '', pattern: '{n}', start: 1, end: null, kinds: [], perTerm: !noTerms, active: true }],
  }));

  const options = [
    ...NUMBERING_PRESETS.map(p => ({
      value: p.id as NumberingChoice,
      label: p.label,
      description: (
        <>
          {p.description} <span className="block">For example: {p.example}</span>
          {p.needsTerms && noTerms && <span className="block font-semibold">Not available: it needs terms.</span>}
        </>
      ),
      disabled: p.needsTerms && noTerms,
    })),
    { value: 'custom' as NumberingChoice, label: 'My own pattern', description: 'Make up any numbering, for example ART-2026-01.' },
    { value: 'none' as NumberingChoice, label: 'No automatic numbers', description: 'Staff type each offering number by hand.' },
  ];
  const showRows = draft.numbering !== 'none' && (draft.addSeries || ctx.existingSeries.length === 0);

  return (
    <div className="space-y-6">
      <p>Each offering gets a number for the catalog and forms. Schola can suggest the next free number; anyone can still type a number by hand.</p>
      {ctx.existingSeries.length > 0 && (
        <Notice title="Your school already has numbering series">
          {ctx.existingSeries.map(s => `${s.name} (${s.pattern})`).join(', ')}. They are kept as they are.
          <div className="mt-2">
            <CheckboxField label="Also add the series below" checked={draft.addSeries} onChange={e => update({ addSeries: e.target.checked })} />
          </div>
        </Notice>
      )}
      <RadioGroup legend="How should offerings be numbered?" name="numbering" value={draft.numbering} onChange={choose} options={options} />
      {showRows && (
        <section aria-labelledby="series-heading" className="space-y-4">
          <h3 id="series-heading" className="text-xl font-semibold text-gray-900">Numbering series</h3>
          {errors.list && <p role="alert" className="field-error">{errors.list}</p>}
          <ol className="space-y-4">
            {draft.series.map((s, i) => {
              const others = [...draft.series.filter(x => x.id !== s.id), ...(draft.addSeries ? ctx.existingSeries : [])];
              const overlaps = seriesOverlaps(s, others, previewTerm);
              return (
                <li key={s.id} className="border-2 border-gray-300 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-lg font-semibold text-gray-900">Series {i + 1}{s.name ? `: ${s.name}` : ''}</h4>
                    {draft.series.length > 1 && (
                      <button type="button" className="btn-secondary" onClick={() => removeRow(s.id)}>
                        <Trash2 className="w-5 h-5" aria-hidden="true" /> Remove{' '}<span className="sr-only">series {i + 1}</span>
                      </button>
                    )}
                  </div>
                  <SeriesFields
                    value={s}
                    onChange={v => setRow(s.id, v)}
                    kinds={draft.offeringKinds}
                    termSystem={draft.termSystem}
                    previewTerm={previewTerm}
                    errors={rowErrors(errors, i)}
                    showActive={false}
                    idPrefix={draft.series.length > 1 ? `Series ${i + 1}` : undefined}
                    warnings={overlaps.length > 0 && (
                      <div className="border border-amber-400 bg-amber-50 text-amber-950 rounded-xl px-4 py-3 text-base">
                        {overlaps.map(o => (
                          <p key={o.name}>
                            &ldquo;{o.name}&rdquo; can give the same numbers (for example <strong>{o.example}</strong>) to the same
                            kind of offering. Change the range or the kinds so that numbers cannot clash.
                          </p>
                        ))}
                      </div>
                    )}
                  />
                </li>
              );
            })}
          </ol>
          <button type="button" className="btn-secondary" onClick={addRow}>
            <Plus className="w-5 h-5" aria-hidden="true" /> Add another series
          </button>
        </section>
      )}
    </div>
  );
}

// ── Step 6: registration ─────────────────────────────────────────────────────

export function RegistrationStep({ draft, update, errors, ctx }: StepProps) {
  const onChange = (registration: RegistrationRules) => update(d => ({
    ...d,
    registration,
    terms: registration.deadlineMode !== d.registration.deadlineMode ? applyDeadlineMode(d.terms, registration.deadlineMode) : d.terms,
  }));
  const termsShown = draft.addTerms && draft.termSystem !== 'none' && draft.registration.deadlineMode !== 'none' ? draft.terms : [];
  return (
    <div className="space-y-6">
      <RegistrationRulesFields value={draft.registration} onChange={onChange} termSystem={draft.termSystem} errors={errors} />
      {termsShown.length > 0 && (
        <section aria-labelledby="term-dates" className="border-2 border-gray-300 rounded-xl p-4 space-y-2">
          <h3 id="term-dates" className="text-lg font-semibold text-gray-900">Registration dates of your terms</h3>
          <ul className="list-disc pl-6 text-base text-gray-800">
            {termsShown.map(t => (
              <li key={t.id}>
                {t.name}: opens {t.registrationOpens ? formatShortDate(t.registrationOpens) : 'when offerings are published'}
                {draft.registration.deadlineMode === 'term'
                  ? `, closes ${t.registrationCloses ? formatShortDate(t.registrationCloses) : '(no deadline)'}`
                  : ', each offering has its own deadline'}
              </li>
            ))}
          </ul>
          <button type="button" className="btn-ghost" onClick={() => ctx.goTo('terms')}>Change these dates on the Terms step</button>
        </section>
      )}
    </div>
  );
}

// ── Step 7: kinds and subjects ───────────────────────────────────────────────

export function KindsStep({ draft, update, errors }: StepProps) {
  const rebuild = (d: WizardDraft): WizardDraft => (
    !d.seriesEdited && d.numbering !== 'custom' && d.numbering !== 'none' ? { ...d, series: generateSeries(d.numbering, d) } : d
  );
  return (
    <KindsCategoriesEditor
      kinds={draft.offeringKinds}
      categories={draft.categories}
      onKinds={offeringKinds => update(d => rebuild({ ...d, offeringKinds }))}
      onCategories={categories => update(d => rebuild({ ...d, categories }))}
      kindErrors={rowErrors(errors, 'kind')}
      categoryErrors={rowErrors(errors, 'category')}
    />
  );
}
