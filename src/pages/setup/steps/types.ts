import type { NumberingSeries, Settings, Term } from '../../../core/model';
import type { FieldErrors } from '../../../core/settingsRules';
import type { DataStore } from '../../../core/store';
import type { StepId, WizardDraft } from '../wizardDraft';

export type DraftUpdate = (change: Partial<WizardDraft> | ((d: WizardDraft) => WizardDraft)) => void;

export interface WizardContext {
  store: DataStore;
  settings: Settings | null;
  existingTerms: Term[];
  existingSeries: NumberingSeries[];
  today: string;
  /** The store already holds offerings, people, registrations or payments (null while counting). */
  hasData: boolean | null;
  /** First run with nothing stored yet: only then may the wizard choose another storage mode. */
  canSwitchStorage: boolean;
  goTo: (step: StepId) => void;
}

export interface StepProps {
  draft: WizardDraft;
  update: DraftUpdate;
  errors: FieldErrors;
  ctx: WizardContext;
}

/** Errors for row `i` of a list, with the "<i>." prefix removed. */
export function rowErrors(errors: FieldErrors, prefix: string | number): FieldErrors {
  const p = `${prefix}.`;
  const out: FieldErrors = {};
  for (const [k, v] of Object.entries(errors)) if (k.startsWith(p)) out[k.slice(p.length)] = v;
  return out;
}
