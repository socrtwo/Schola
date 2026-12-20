import { BigField, StepCard, StepNav } from './layout';
import type { FormData, SetField } from './model';
import type { FormErrors } from './validation';

interface Props {
  data: FormData;
  set: SetField;
  errors: FormErrors;
  problems: number;
  isPaper: boolean;
  /** Today's date (ISO). A date of birth must be earlier. */
  today: string;
  nextLabel: string;
  onNext: () => void;
  onBack: () => void;
}

/** Step 1: name and (optionally) date of birth. */
export function PersonalStep({ data, set, errors, problems, isPaper, today, nextLabel, onNext, onBack }: Props) {
  return (
    <StepCard
      title={isPaper ? 'Who is registering?' : 'About you'}
      subtitle={isPaper ? 'Copy the name from the paper form exactly as it is written.' : 'Please tell us your name.'}
      problems={problems}
      onSubmit={onNext}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <BigField
          id="reg-firstName"
          label="First name"
          required
          type="text"
          autoComplete={isPaper ? 'off' : 'given-name'}
          autoCapitalize="words"
          value={data.firstName}
          onChange={e => set('firstName', e.target.value)}
          error={errors.firstName}
        />
        <BigField
          id="reg-lastName"
          label="Last name"
          required
          type="text"
          autoComplete={isPaper ? 'off' : 'family-name'}
          autoCapitalize="words"
          value={data.lastName}
          onChange={e => set('lastName', e.target.value)}
          error={errors.lastName}
        />
      </div>

      <BigField
        id="reg-dob"
        label="Date of birth"
        optional
        type="date"
        min="1900-01-01"
        max={today}
        autoComplete={isPaper ? 'off' : 'bday'}
        value={data.dob}
        onChange={e => set('dob', e.target.value)}
        error={errors.dob}
        help={isPaper
          ? 'Leave blank if the form does not give one. It helps tell apart two people who share a name.'
          : 'You may leave this blank. We use it only to tell apart people who share the same name.'}
        className="sm:max-w-md"
      />

      <StepNav onBack={onBack} backLabel="Back to start" nextLabel={nextLabel} submit />
    </StepCard>
  );
}
