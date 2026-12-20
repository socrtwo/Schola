import { formatPhone } from '../../domain/text';
import { BigField, BigSelect, FieldError, StepCard, StepNav } from './layout';
import { US_STATES, type FormData, type SetField } from './model';
import type { FormErrors } from './validation';

interface Props {
  data: FormData;
  set: SetField;
  errors: FormErrors;
  problems: number;
  isPaper: boolean;
  nextLabel: string;
  onNext: () => void;
  onBack: () => void;
}

/** Step 2: how to reach the person. Self-service needs an email or a phone; a paper form may have neither. */
export function ContactStep({ data, set, errors, problems, isPaper, nextLabel, onNext, onBack }: Props) {
  // A default state that is not one of the listed codes still has to be selectable.
  const states = data.state && !US_STATES.includes(data.state) ? [data.state, ...US_STATES] : US_STATES;
  const reachError = errors.reach ? 'reg-reach-error' : undefined;

  return (
    <StepCard
      title={isPaper ? 'Contact details on the form' : 'How can we reach you?'}
      subtitle={isPaper
        ? 'Copy what the form gives. Every box on this step may be left blank.'
        : 'Please give us an email address or a phone number (both is best). We use them to confirm your registration and to tell you if a class changes or is cancelled.'}
      problems={problems}
      onSubmit={onNext}
    >
      <FieldError id="reg-reach-error" message={errors.reach} />

      <BigField
        id="reg-email"
        label="Email address"
        optional={isPaper}
        type="email"
        inputMode="email"
        autoComplete={isPaper ? 'off' : 'email'}
        autoCapitalize="none"
        spellCheck={false}
        value={data.email}
        onChange={e => set('email', e.target.value)}
        error={errors.email}
        invalid={!!errors.reach}
        describedBy={reachError}
        help="For example: name@example.org"
      />

      <BigField
        id="reg-phone"
        label="Phone number"
        optional={isPaper}
        type="tel"
        inputMode="tel"
        autoComplete={isPaper ? 'off' : 'tel'}
        value={data.phone}
        onChange={e => set('phone', e.target.value)}
        onBlur={e => set('phone', formatPhone(e.target.value))}
        error={errors.phone}
        invalid={!!errors.reach}
        describedBy={reachError}
        help="Include the area code, for example 555-555-0142."
      />

      <fieldset className="border-t border-gray-200 pt-6">
        <legend className="text-xl font-bold text-gray-900 pr-3">
          Mailing address <span className="font-normal text-gray-700">(optional)</span>
        </legend>
        {!isPaper && <p className="help-text mt-0 mb-4">Fill this in if you would like printed materials mailed to you.</p>}
        <div className="space-y-5">
          <BigField
            id="reg-street"
            label="Street address"
            type="text"
            autoComplete={isPaper ? 'off' : 'street-address'}
            value={data.street}
            onChange={e => set('street', e.target.value)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-5">
            <BigField
              id="reg-city"
              label="City"
              type="text"
              autoComplete={isPaper ? 'off' : 'address-level2'}
              value={data.city}
              onChange={e => set('city', e.target.value)}
              className="sm:col-span-3"
            />
            <BigSelect
              id="reg-state"
              label="State"
              autoComplete={isPaper ? 'off' : 'address-level1'}
              value={data.state}
              onChange={e => set('state', e.target.value)}
              className="sm:col-span-1"
            >
              <option value="">—</option>
              {states.map(s => <option key={s} value={s}>{s}</option>)}
            </BigSelect>
            <BigField
              id="reg-zip"
              label="ZIP code"
              type="text"
              inputMode="numeric"
              autoComplete={isPaper ? 'off' : 'postal-code'}
              maxLength={10}
              value={data.zip}
              onChange={e => set('zip', e.target.value)}
              error={errors.zip}
              className="sm:col-span-2"
            />
          </div>
        </div>
      </fieldset>

      <StepNav onBack={onBack} nextLabel={nextLabel} submit />
    </StepCard>
  );
}
