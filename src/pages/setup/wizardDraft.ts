/**
 * The setup wizard's answers while it runs. They are kept in this browser
 * tab's sessionStorage after every change, so the person can leave and come
 * back (and so the wizard survives the reload into a newly chosen storage
 * mode). Passwords are never kept here.
 */
import { defaultSettings } from '../../core/defaults';
import { newId } from '../../core/ids';
import type {
  BaseRecord, NewRecord, NumberingSeries, OfferingKind, OrgProfile, RecordPatch, RegistrationRules, Settings,
  Term, TermSystem,
} from '../../core/model';
import {
  hasErrors, validateCategories, validateOfferingKinds, validateOrg, validateRegistrationRules, validateSeries,
  validateTerm, type FieldErrors,
} from '../../core/settingsRules';
import type { StorageKind } from '../../core/store';
import { numberForTerm } from '../../core/termOrder';
import {
  currentTermIndex, defaultStartYear, NUMBERING_PRESETS, presetSeries, suggestTerms,
  type NumberingPresetId, type QuarterNaming, type SeriesDraft, type TermDraft,
} from '../../core/termTemplates';

export const STEPS = [
  { id: 'start', title: 'How would you like to set up Schola?', short: 'Start' },
  { id: 'storage', title: "Where to keep the school's records", short: 'Storage' },
  { id: 'profile', title: 'Your school', short: 'School' },
  { id: 'terms', title: 'Terms', short: 'Terms' },
  { id: 'numbering', title: 'Offering numbers', short: 'Numbers' },
  { id: 'registration', title: 'Registration rules', short: 'Registration' },
  { id: 'kinds', title: 'Kinds of offering and subjects', short: 'Kinds' },
  { id: 'admin', title: 'The first administrator', short: 'Administrator' },
  { id: 'data', title: 'What to start with', short: 'Data' },
  { id: 'summary', title: 'Check your answers and finish', short: 'Finish' },
] as const;

export type StepId = typeof STEPS[number]['id'];

export type TermRow = TermDraft & { id: string };
export type SeriesRow = SeriesDraft & { id: string };
export type NumberingChoice = NumberingPresetId | 'custom' | 'none';
export type StartData = 'empty' | 'demo' | 'legacy' | 'backup';
export type AdminState = 'pending' | 'created' | 'skipped' | 'not-needed';

export interface WizardDraft {
  v: 1;
  step: StepId;
  mode: 'wizard' | 'manual' | null;
  /** The storage mode this draft was last used with (to notice a reload into another mode). */
  storeKind: StorageKind;
  storage: {
    kind: StorageKind;
    supabaseUrl: string;
    supabaseKey: string;
    /** Set when the wizard saved a new storage choice and reloaded into it. */
    switchedTo: StorageKind | null;
  };
  /** Version of the settings record the answers started from (null = there was none). */
  baseSettingsVersion: number | null;
  org: OrgProfile;
  timezone: string;
  termSystem: TermSystem;
  quarterNaming: QuarterNaming;
  startYear: number;
  customCount: number;
  /** Add the suggested terms (false on a re-run that keeps the existing terms only). */
  addTerms: boolean;
  terms: TermRow[];
  currentTermId: string | null;
  numbering: NumberingChoice;
  /** Add the series below (false on a re-run that keeps the existing series only). */
  addSeries: boolean;
  series: SeriesRow[];
  /** The person changed a series by hand; changing kinds then no longer rebuilds the preset. */
  seriesEdited: boolean;
  registration: RegistrationRules;
  offeringKinds: OfferingKind[];
  categories: string[];
  admin: AdminState;
  startData: StartData;
}

const KEY = 'schola:setup-wizard';
const STEP_IDS = STEPS.map(s => s.id) as readonly string[];

function session(): Storage | null {
  try { return globalThis.sessionStorage ?? null; } catch { return null; }
}

export function loadWizardDraft(): WizardDraft | null {
  try {
    const raw = session()?.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as WizardDraft;
    if (d?.v !== 1 || !STEP_IDS.includes(d.step) || !d.org || !d.registration) return null;
    return d;
  } catch {
    return null;
  }
}

/** False when this browser would not keep the answers (they then last only while the page is open). */
export function saveWizardDraft(d: WizardDraft): boolean {
  try {
    session()?.setItem(KEY, JSON.stringify(d));
    return true;
  } catch {
    return false;
  }
}

/** Forget the wizard's answers ("Start over", after finishing, "Run setup again"). */
export function clearWizardProgress(): void {
  try { session()?.removeItem(KEY); } catch { /* nothing to clear */ }
}

export function stepIndex(step: StepId): number {
  return STEPS.findIndex(s => s.id === step);
}

/** Status by date: finished terms 'closed', the current one 'open', later ones 'planning'. */
export function withStatuses(rows: TermRow[], currentId: string | null, today: string): TermRow[] {
  return rows.map(t => ({
    ...t,
    status: t.id === currentId ? 'open' : t.endDate && t.endDate < today ? 'closed' : 'planning',
  }));
}

/** Suggested terms for the draft's choices, numbered like those the school has. */
export function generateTerms(
  d: Pick<WizardDraft, 'termSystem' | 'startYear' | 'quarterNaming' | 'customCount' | 'registration'>,
  existingTerms: readonly Pick<Term, 'name' | 'code' | 'sequence' | 'startDate'>[],
  today: string,
): { terms: TermRow[]; currentTermId: string | null } {
  const known = [...existingTerms];
  const rows = suggestTerms(d.termSystem, {
    startYear: d.startYear, quarterNaming: d.quarterNaming, customCount: d.customCount,
    deadlineMode: d.registration.deadlineMode,
  }).map(t => {
    const row = { ...t, id: newId(), sequence: existingTerms.length ? numberForTerm(t, known, t.sequence) : t.sequence };
    known.push(row);
    return row;
  });
  const i = currentTermIndex(rows, today);
  const currentTermId = i >= 0 ? rows[i].id : null;
  return { terms: withStatuses(rows, currentTermId, today), currentTermId };
}

/** Series for a numbering choice ('custom' starts from one blank series; 'none' has none). */
export function generateSeries(
  choice: NumberingChoice,
  d: Pick<WizardDraft, 'offeringKinds' | 'categories' | 'termSystem' | 'startYear'>,
): SeriesRow[] {
  if (choice === 'none') return [];
  if (choice === 'custom') {
    return [{ id: newId(), name: 'All offerings', pattern: '{n}', start: 1, end: null, kinds: [], perTerm: d.termSystem !== 'none', active: true }];
  }
  return presetSeries(choice, {
    kinds: d.offeringKinds, categories: d.categories, hasTerms: d.termSystem !== 'none', year: d.startYear,
  }).map(s => ({ ...s, id: newId() }));
}

/** First answers: the school's current settings if it has any, else the defaults. */
export function initialDraft(ctx: {
  settings: Settings | null;
  existingTerms: readonly Term[];
  existingSeries: readonly NumberingSeries[];
  storeKind: StorageKind;
  today: string;
}): WizardDraft {
  const s = ctx.settings ?? defaultSettings();
  const termSystem = s.termSystem;
  const base = {
    termSystem, startYear: defaultStartYear(termSystem, ctx.today), quarterNaming: 'numbered' as QuarterNaming,
    customCount: 2, registration: { ...s.registration },
  };
  const generated = generateTerms(base, ctx.existingTerms, ctx.today);
  const hasTerms = ctx.existingTerms.length > 0;
  const numbering: NumberingChoice = 'running';
  const kinds = s.offeringKinds.map(k => ({ ...k }));
  return {
    v: 1,
    step: 'start',
    mode: null,
    storeKind: ctx.storeKind,
    storage: { kind: ctx.storeKind, supabaseUrl: '', supabaseKey: '', switchedTo: null },
    baseSettingsVersion: ctx.settings?.version ?? null,
    org: { ...s.org },
    timezone: s.timezone,
    ...base,
    addTerms: !hasTerms && termSystem !== 'none',
    terms: generated.terms,
    currentTermId: hasTerms ? s.currentTermId : generated.currentTermId,
    numbering,
    addSeries: ctx.existingSeries.length === 0,
    series: generateSeries(numbering, { offeringKinds: kinds, categories: s.categories, termSystem, startYear: base.startYear }),
    seriesEdited: false,
    offeringKinds: kinds,
    categories: [...s.categories],
    admin: 'pending',
    startData: 'empty',
  };
}

/**
 * A saved draft opened in a different storage mode (after the wizard
 * reloaded into the newly chosen mode): its settings version belongs to the
 * old place, so start again from what the new place holds.
 */
export function rebaseDraft(d: WizardDraft, storeKind: StorageKind, settings: Settings | null): WizardDraft {
  if (d.storeKind === storeKind) return d;
  return { ...d, storeKind, storage: { ...d.storage, kind: storeKind }, baseSettingsVersion: settings?.version ?? null, admin: 'pending' };
}

export interface StepContext {
  existingTerms: readonly Term[];
}

/** Problems that keep the person on a step; keys are field names (or "<row>.<field>"). */
export function validateStep(step: StepId, d: WizardDraft, ctx: StepContext): FieldErrors {
  switch (step) {
    case 'profile':
      return validateOrg(d.org);
    case 'terms': {
      const e: FieldErrors = {};
      if (d.termSystem === 'none' || !d.addTerms) return e;
      if (!d.terms.length) e.list = 'Add at least one term, or choose "No terms".';
      d.terms.forEach((t, i) => {
        const others = [...ctx.existingTerms, ...d.terms.filter((_, j) => j !== i)];
        for (const [k, v] of Object.entries(validateTerm(t, others))) e[`${i}.${k}`] = v;
      });
      return e;
    }
    case 'numbering': {
      const e: FieldErrors = {};
      if (!d.addSeries || d.numbering === 'none') return e;
      if (!d.series.length) e.list = 'Add a series, or choose to type numbers by hand.';
      d.series.forEach((s, i) => {
        for (const [k, v] of Object.entries(validateSeries(s, d.termSystem))) e[`${i}.${k}`] = v;
      });
      return e;
    }
    case 'registration':
      return validateRegistrationRules(d.registration, d.termSystem);
    case 'kinds': {
      const e: FieldErrors = {};
      for (const [k, v] of Object.entries(validateOfferingKinds(d.offeringKinds))) e[`kind.${k}`] = v;
      for (const [k, v] of Object.entries(validateCategories(d.categories))) e[`category.${k}`] = v;
      return e;
    }
    default:
      return {};
  }
}

/** Steps (other than the summary) whose answers have problems. */
export function stepsWithProblems(d: WizardDraft, ctx: StepContext): StepId[] {
  return STEPS.map(s => s.id).filter(id => hasErrors(validateStep(id, d, ctx)));
}

export interface SetupPlan {
  /** Every field of a new settings record. */
  settingsValues: Omit<Settings, keyof BaseRecord>;
  /** The fields the wizard sets on an existing settings record. */
  settingsPatch: RecordPatch<Settings>;
  terms: (NewRecord<Term> & { id: string })[];
  series: (NewRecord<NumberingSeries> & { id: string })[];
}

/** What finishing the wizard writes. */
export function buildPlan(d: WizardDraft, ctx: {
  settings: Settings | null;
  existingTerms: readonly Term[];
  now: string;
  /** The demonstration data brings its own terms and series. */
  skipTermsAndSeries?: boolean;
}): SetupPlan {
  const kindKeys = new Set(d.offeringKinds.map(k => k.key));
  const terms = !ctx.skipTermsAndSeries && d.addTerms && d.termSystem !== 'none'
    ? d.terms.map(t => ({ ...t, name: t.name.trim(), code: t.code.trim() }))
    : [];
  const series = !ctx.skipTermsAndSeries && d.addSeries && d.numbering !== 'none'
    ? d.series.map(s => ({ ...s, name: s.name.trim(), pattern: s.pattern.trim(), kinds: s.kinds.filter(k => kindKeys.has(k)) }))
    : [];
  const knownTermIds = new Set([...ctx.existingTerms.map(t => t.id), ...terms.map(t => t.id)]);
  const currentTermId = d.termSystem !== 'none' && d.currentTermId && knownTermIds.has(d.currentTermId) ? d.currentTermId : null;
  const settingsPatch: RecordPatch<Settings> = {
    org: { ...d.org, name: d.org.name.trim() },
    timezone: d.timezone,
    termSystem: d.termSystem,
    currentTermId,
    offeringKinds: d.offeringKinds.map(k => ({ ...k, label: k.label.trim() })),
    categories: d.categories.map(c => c.trim()).filter(Boolean),
    registration: { ...d.registration },
    setupMode: 'wizard',
    setupCompletedAt: ctx.now,
  };
  return {
    settingsValues: { ...recordValues(ctx.settings ?? defaultSettings(ctx.now)), ...settingsPatch } as Omit<Settings, keyof BaseRecord>,
    settingsPatch,
    terms,
    series,
  };
}

/** A record without id, createdAt, updatedAt and version. */
export function recordValues<T extends BaseRecord>(r: T): Omit<T, keyof BaseRecord> {
  const copy: Partial<T> = { ...r };
  delete copy.id; delete copy.createdAt; delete copy.updatedAt; delete copy.version;
  return copy as Omit<T, keyof BaseRecord>;
}

export function numberingLabel(choice: NumberingChoice): string {
  if (choice === 'none') return 'Typed by hand (no numbering series)';
  if (choice === 'custom') return 'My own pattern';
  return NUMBERING_PRESETS.find(p => p.id === choice)?.label ?? choice;
}
