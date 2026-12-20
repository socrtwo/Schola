import type { OrgProfile } from '../../../core/model';
import type { FieldErrors } from '../../../core/settingsRules';
import { TextAreaField, TextField } from '../../../ui';

/** The school's name, address and contact details (setup wizard and Settings). */
export function OrgProfileFields({ value, onChange, errors = {} }: {
  value: OrgProfile;
  onChange: (next: OrgProfile) => void;
  errors?: FieldErrors;
}) {
  const set = <K extends keyof OrgProfile>(key: K, v: OrgProfile[K]) => onChange({ ...value, [key]: v });
  const text = (key: Exclude<keyof OrgProfile, 'logoAttachmentId'>) => ({
    value: (value[key] as string | undefined) ?? '',
    onChange: (e: { target: { value: string } }) => set(key, e.target.value === '' && key !== 'name' ? undefined : e.target.value),
    error: errors[key],
  });
  return (
    <div className="space-y-4">
      <TextField label="Name of your school or program" autoComplete="organization" {...text('name')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Short name" optional help="Used where space is tight, for example on name tags." {...text('shortName')} />
        <TextField label="Motto or tagline" optional {...text('tagline')} />
      </div>
      <TextField label="Street address" optional autoComplete="street-address" {...text('street')} />
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="City or town" optional autoComplete="address-level2" {...text('city')} />
        <TextField label="State" optional autoComplete="address-level1" {...text('state')} />
        <TextField label="ZIP code" optional autoComplete="postal-code" {...text('zip')} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Phone" optional type="tel" autoComplete="tel" help="For example 555-0100." {...text('phone')} />
        <TextField label="Email" optional type="email" autoComplete="email" help="For example office@example.org." {...text('email')} />
      </div>
      <TextField label="Website" optional type="url" help="The full address, for example https://example.org." {...text('website')} />
      <TextField
        label="Make checks payable to"
        optional
        help="Printed on the mail-in registration form."
        {...text('checksPayableTo')}
      />
      <TextAreaField
        label="Mail registrations to"
        optional
        help="Only if paper registrations go to a different address than the one above."
        rows={3}
        {...text('mailRegistrationsTo')}
      />
    </div>
  );
}
