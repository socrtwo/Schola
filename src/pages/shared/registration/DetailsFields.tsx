/**
 * Name, contact, address, birth date, membership, emergency contact,
 * accessibility needs, contact preferences and the school's own questions.
 * Used by the public registration page (large) and by staff entry (normal).
 */
import type { CustomFieldDef, RegistrationRules } from '../../../core/model';
import type { DetailsDraft } from './details';
import { detailsFieldId } from './details';
import { CheckInput, RadioGroup, SelectInput, TextArea, TextInput, type FieldSize } from './fields';

interface Props {
  idPrefix: string;
  value: DetailsDraft;
  onChange: (next: DetailsDraft) => void;
  errors: Record<string, string>;
  rules: RegistrationRules;
  formFields: readonly CustomFieldDef[];
  /** e.g. "Membership"; null when the school has no membership. */
  membershipLabel: string | null;
  /** Ask for the building and unit: a school whose students live in one community. [] = the building is typed. */
  buildings?: readonly string[] | null;
  size?: FieldSize;
  /** Staff wording ("the person") instead of "you". */
  staff?: boolean;
}

export function DetailsFields({ idPrefix, value, onChange, errors, rules, formFields, membershipLabel, buildings = null, size = 'normal', staff = false }: Props) {
  const set = <K extends keyof DetailsDraft>(key: K, v: DetailsDraft[K]) => onChange({ ...value, [key]: v });
  const setCustom = (key: string, v: string) => onChange({ ...value, custom: { ...value.custom, [key]: v } });
  const id = (key: string) => detailsFieldId(idPrefix, key);
  const err = (key: string) => errors[key] ?? null;
  const big = size === 'large';
  const section = big ? 'text-2xl font-bold text-gray-900' : 'text-lg font-bold text-gray-900';
  const addressOptional = staff || !rules.requireAddress;
  const contactError = errors.contact ?? null;

  return (
    <div className={big ? 'space-y-8' : 'space-y-5'}>
      <section aria-labelledby={`${idPrefix}-name-h`} className={big ? 'space-y-5' : 'space-y-4'}>
        <h2 id={`${idPrefix}-name-h`} className={section}>Name</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput id={id('firstName')} label="First name" size={size} autoComplete={staff ? 'off' : 'given-name'}
            value={value.firstName} onChange={e => set('firstName', e.target.value)} error={err('firstName')} />
          <TextInput id={id('lastName')} label="Last name" size={size} autoComplete={staff ? 'off' : 'family-name'}
            value={value.lastName} onChange={e => set('lastName', e.target.value)} error={err('lastName')} />
        </div>
      </section>

      <section aria-labelledby={`${idPrefix}-contact-h`} className={big ? 'space-y-5' : 'space-y-4'}>
        <h2 id={`${idPrefix}-contact-h`} className={section}>How to reach {staff ? 'them' : 'you'}</h2>
        {!staff && <p className={big ? 'text-lg text-gray-700' : 'text-base text-gray-700'}>Please give an email address, a phone number, or both.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput id={id('email')} label="Email address" size={size} optional type="email" inputMode="email"
            autoComplete={staff ? 'off' : 'email'} value={value.email} onChange={e => set('email', e.target.value)}
            error={err('email') ?? contactError} />
          <TextInput id={id('phone')} label="Phone number" size={size} optional type="tel" inputMode="tel"
            autoComplete={staff ? 'off' : 'tel'} value={value.phone} onChange={e => set('phone', e.target.value)}
            error={err('phone')} help="With the area code, for example 555-555-0123." />
        </div>
      </section>

      {buildings && (
        <section aria-labelledby={`${idPrefix}-home-h`} className={big ? 'space-y-5' : 'space-y-4'}>
          <h2 id={`${idPrefix}-home-h`} className={section}>Building and unit</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {buildings.length > 0 ? (
              <SelectInput id={id('building')} label="Building" size={size} optional value={value.building} onChange={e => set('building', e.target.value)}>
                <option value="">Choose…</option>
                {buildings.map(b => <option key={b} value={b}>{b}</option>)}
              </SelectInput>
            ) : <TextInput id={id('building')} label="Building" size={size} optional autoComplete="off" value={value.building} onChange={e => set('building', e.target.value)} />}
            <TextInput id={id('unit')} label="Unit" size={size} optional autoComplete="off" value={value.unit} onChange={e => set('unit', e.target.value)} />
          </div>
        </section>
      )}

      <section aria-labelledby={`${idPrefix}-address-h`} className={big ? 'space-y-5' : 'space-y-4'}>
        <h2 id={`${idPrefix}-address-h`} className={section}>Mailing address</h2>
        <TextInput id={id('street')} label="Street address" size={size} optional={addressOptional}
          autoComplete={staff ? 'off' : 'street-address'} value={value.street} onChange={e => set('street', e.target.value)} error={err('street')} />
        <div className="grid gap-4 sm:grid-cols-6">
          <TextInput className="sm:col-span-3" id={id('city')} label="City or town" size={size} optional={addressOptional}
            autoComplete={staff ? 'off' : 'address-level2'} value={value.city} onChange={e => set('city', e.target.value)} error={err('city')} />
          <TextInput className="sm:col-span-1" id={id('state')} label="State" size={size} optional={addressOptional}
            autoComplete={staff ? 'off' : 'address-level1'} value={value.state} onChange={e => set('state', e.target.value)} error={err('state')} />
          <TextInput className="sm:col-span-2" id={id('zip')} label="ZIP code" size={size} optional={addressOptional} inputMode="numeric"
            autoComplete={staff ? 'off' : 'postal-code'} value={value.zip} onChange={e => set('zip', e.target.value)} error={err('zip')} />
        </div>
      </section>

      <section aria-labelledby={`${idPrefix}-more-h`} className={big ? 'space-y-5' : 'space-y-4'}>
        <h2 id={`${idPrefix}-more-h`} className={section}>A little more</h2>
        <TextInput id={id('birthDate')} label="Date of birth" size={size} optional={staff || !rules.requireBirthDate} type="date"
          autoComplete={staff ? 'off' : 'bday'} value={value.birthDate} onChange={e => set('birthDate', e.target.value)} error={err('birthDate')}
          className="max-w-xs" />
        {membershipLabel && (
          <RadioGroup
            id={id('member')}
            size={size}
            optional
            legend={staff ? `Member (${membershipLabel})?` : `Are you a member? (${membershipLabel})`}
            help={staff ? 'Members pay the member price where there is one.' : 'Members pay the member price where there is one. We check membership when we confirm your registration.'}
            value={value.member}
            onChange={v => set('member', v)}
            options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]}
          />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput id={id('emergencyContactName')} label="Emergency contact name" size={size} optional autoComplete="off"
            value={value.emergencyContactName} onChange={e => set('emergencyContactName', e.target.value)} error={err('emergencyContactName')} />
          <TextInput id={id('emergencyContactPhone')} label="Emergency contact phone" size={size} optional type="tel" inputMode="tel" autoComplete="off"
            value={value.emergencyContactPhone} onChange={e => set('emergencyContactPhone', e.target.value)} error={err('emergencyContactPhone')} />
        </div>
        <TextArea id={id('accessibilityNeeds')} label={staff ? 'Accessibility needs' : 'Is there anything we should arrange so you can take part?'} size={size} optional
          help={staff ? undefined : 'For example a seat near the front, step-free access or large-print handouts.'}
          value={value.accessibilityNeeds} onChange={e => set('accessibilityNeeds', e.target.value)} error={err('accessibilityNeeds')} />
        <fieldset>
          <legend className={big ? 'label-lg' : 'field-label'}>{staff ? 'They are happy to hear from us by' : 'You are happy to hear from us by'}</legend>
          <div className="space-y-2">
            <CheckInput id={id('contactEmail')} size={size} label="Email" checked={value.contactEmail} onChange={e => set('contactEmail', e.target.checked)} />
            {staff && (
              <CheckInput id={id('contactNews')} size={size} label="The weekly email and other news" disabled={!value.contactEmail}
                help="Only if they asked for it. Without the tick they still get the emails about their own registrations."
                checked={value.contactEmail && value.contactNews} onChange={e => set('contactNews', e.target.checked)} />
            )}
            <CheckInput id={id('contactSms')} size={size} label="Text message" checked={value.contactSms} onChange={e => set('contactSms', e.target.checked)} />
            <CheckInput id={id('contactMail')} size={size} label="Post (letters by mail)" checked={value.contactMail} onChange={e => set('contactMail', e.target.checked)} />
          </div>
        </fieldset>
      </section>

      {formFields.length > 0 && (
        <section aria-labelledby={`${idPrefix}-custom-h`} className={big ? 'space-y-5' : 'space-y-4'}>
          <h2 id={`${idPrefix}-custom-h`} className={section}>{staff ? 'Other questions on the form' : 'A few more questions'}</h2>
          {formFields.map(f => (
            <CustomField key={f.key} def={f} idPrefix={idPrefix} size={size} staff={staff}
              value={value.custom[f.key] ?? ''} onChange={v => setCustom(f.key, v)} error={err(`custom.${f.key}`)} />
          ))}
        </section>
      )}
    </div>
  );
}

/** One of the school's own questions. */
export function CustomField({ def, idPrefix, value, onChange, error, size, staff }: {
  def: CustomFieldDef; idPrefix: string; value: string; onChange: (v: string) => void; error: string | null; size: FieldSize; staff: boolean;
}) {
  const fid = detailsFieldId(idPrefix, `custom.${def.key}`);
  const optional = staff || !def.required;
  switch (def.type) {
    case 'longtext':
      return <TextArea id={fid} label={def.label} size={size} optional={optional} value={value} onChange={e => onChange(e.target.value)} error={error} />;
    case 'yesno':
      return (
        <RadioGroup id={fid} legend={def.label} size={size} optional={optional} value={value as '' | 'yes' | 'no'}
          onChange={onChange} error={error} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} />
      );
    case 'choice':
      return (
        <SelectInput id={fid} label={def.label} size={size} optional={optional} value={value} onChange={e => onChange(e.target.value)} error={error}>
          <option value="">Choose…</option>
          {(def.options ?? []).map(o => <option key={o} value={o}>{o}</option>)}
        </SelectInput>
      );
    case 'number':
      return <TextInput id={fid} label={def.label} size={size} optional={optional} inputMode="decimal" value={value} onChange={e => onChange(e.target.value)} error={error} className="max-w-xs" />;
    case 'date':
      return <TextInput id={fid} label={def.label} size={size} optional={optional} type="date" value={value} onChange={e => onChange(e.target.value)} error={error} className="max-w-xs" />;
    default:
      return <TextInput id={fid} label={def.label} size={size} optional={optional} value={value} onChange={e => onChange(e.target.value)} error={error} />;
  }
}
