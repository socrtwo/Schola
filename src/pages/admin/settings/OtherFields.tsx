import type { MembershipRules } from '../../../core/model';
import type { FieldErrors } from '../../../core/settingsRules';
import { CheckboxField, SelectField, TextField } from '../../../ui';
import { CentsField, RadioGroup } from './fields';

export function MembershipFields({ value, onChange, errors = {} }: {
  value: MembershipRules;
  onChange: (next: MembershipRules) => void;
  errors?: FieldErrors;
}) {
  return (
    <div className="space-y-4">
      <CheckboxField
        label="The school has paid membership"
        help="Members can be charged a lower price for offerings."
        checked={value.enabled}
        onChange={e => onChange({ ...value, enabled: e.target.checked })}
      />
      {value.enabled && (
        <>
          <TextField label="What you call it" help="For example Annual membership." value={value.label}
            onChange={e => onChange({ ...value, label: e.target.value })} error={errors.label} />
          <CentsField label="Membership fee" cents={value.feeCents} onCents={c => onChange({ ...value, feeCents: c })} error={errors.feeCents} />
        </>
      )}
    </div>
  );
}

const COMMON_ZONES = [
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles',
  'America/Anchorage', 'Pacific/Honolulu',
];

export function timeZones(current: string): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  let zones: string[] = COMMON_ZONES;
  try { zones = intl.supportedValuesOf?.('timeZone') ?? COMMON_ZONES; } catch { /* older browsers */ }
  return zones.includes(current) ? zones : [current, ...zones];
}

export function TimeAndWeekFields({ timezone, weekStartsOn, onTimezone, onWeekStartsOn }: {
  timezone: string;
  weekStartsOn: 0 | 1;
  onTimezone: (tz: string) => void;
  onWeekStartsOn: (d: 0 | 1) => void;
}) {
  return (
    <div className="space-y-4">
      <SelectField label="Time zone" help="Dates and times are shown in this time zone." value={timezone} onChange={e => onTimezone(e.target.value)}>
        {timeZones(timezone).map(z => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
      </SelectField>
      <RadioGroup
        legend="Weeks start on"
        name="weekStartsOn"
        value={String(weekStartsOn) as '0' | '1'}
        onChange={v => onWeekStartsOn(v === '1' ? 1 : 0)}
        options={[{ value: '0', label: 'Sunday' }, { value: '1', label: 'Monday' }]}
      />
    </div>
  );
}
