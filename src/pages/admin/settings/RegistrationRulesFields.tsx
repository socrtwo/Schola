import type { RegistrationRules, TermSystem } from '../../../core/model';
import type { FieldErrors } from '../../../core/settingsRules';
import { CheckboxField } from '../../../ui';
import { CentsField, RadioGroup, WholeNumberField } from './fields';

/** How registration works: deadlines, late registration, waitlist, walk-ins, the public form. */
export function RegistrationRulesFields({ value, onChange, termSystem, errors = {} }: {
  value: RegistrationRules;
  onChange: (next: RegistrationRules) => void;
  termSystem: TermSystem;
  errors?: FieldErrors;
}) {
  const set = <K extends keyof RegistrationRules>(key: K, v: RegistrationRules[K]) => onChange({ ...value, [key]: v });
  const noTerms = termSystem === 'none';
  return (
    <div className="space-y-6">
      <RadioGroup
        legend="Registration deadlines"
        name="deadlineMode"
        value={value.deadlineMode}
        onChange={v => set('deadlineMode', v)}
        error={errors.deadlineMode}
        options={[
          { value: 'none', label: 'No deadlines', description: 'People can register until an offering has taken place.' },
          {
            value: 'term', label: 'One deadline for each term',
            description: noTerms ? 'Not available: your school does not use terms.' : 'Each term has a last day to register. You set it on the Terms page.',
            disabled: noTerms && value.deadlineMode !== 'term',
          },
          { value: 'per-offering', label: 'A deadline before each offering starts', description: 'Registration closes a number of days before the first meeting.' },
        ]}
      />
      {value.deadlineMode === 'per-offering' && (
        <WholeNumberField
          label="How many days before the first meeting does registration close?"
          help="0 means registration stays open until the day of the first meeting."
          value={value.daysBeforeFirstSession}
          onValue={n => set('daysBeforeFirstSession', n)}
          emptyValue={0}
          error={errors.daysBeforeFirstSession}
          min={0}
        />
      )}
      {value.deadlineMode !== 'none' && (
        <div className="space-y-3">
          <CheckboxField
            label="Accept late registrations after the deadline"
            checked={value.allowLateRegistration}
            onChange={e => set('allowLateRegistration', e.target.checked)}
          />
          {value.allowLateRegistration && (
            <CentsField
              label="Late fee"
              help="Added once to a late registration. Enter 0 for no late fee."
              cents={value.lateFeeCents}
              onCents={c => set('lateFeeCents', c)}
              error={errors.lateFeeCents}
            />
          )}
        </div>
      )}
      <fieldset className="space-y-3">
        <legend className="field-label">Other choices</legend>
        <CheckboxField
          label="Keep a waiting list when an offering is full"
          checked={value.waitlistEnabled}
          onChange={e => set('waitlistEnabled', e.target.checked)}
        />
        <CheckboxField
          label="Allow walk-ins (people may pay at the door without registering)"
          checked={value.walkInsAllowed}
          onChange={e => set('walkInsAllowed', e.target.checked)}
        />
        <CheckboxField
          label="Offer the online registration form to the public"
          help="Where people can reach it depends on where the school's data is kept. With Supabase anyone can use it from home."
          checked={value.publicFormEnabled}
          onChange={e => set('publicFormEnabled', e.target.checked)}
        />
        <CheckboxField
          label="Ask for date of birth (required)"
          checked={value.requireBirthDate}
          onChange={e => set('requireBirthDate', e.target.checked)}
        />
        <CheckboxField
          label="Ask for a mailing address (required)"
          checked={value.requireAddress}
          onChange={e => set('requireAddress', e.target.checked)}
        />
      </fieldset>
    </div>
  );
}
