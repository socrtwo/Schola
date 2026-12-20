import type { CommunicationSettings, MembershipRules } from '../../../core/model';
import type { FieldErrors } from '../../../core/settingsRules';
import { CheckboxField, Notice, SelectField, TextField } from '../../../ui';
import { CentsField, RadioGroup, WEEKDAY_NAMES } from './fields';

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

export function CommunicationsFields({ value, onChange, errors = {} }: {
  value: CommunicationSettings;
  onChange: (next: CommunicationSettings) => void;
  errors?: FieldErrors;
}) {
  const set = <K extends keyof CommunicationSettings>(k: K, v: CommunicationSettings[K]) => onChange({ ...value, [k]: v });
  return (
    <div className="space-y-4">
      <Notice title="Automatic sending comes in a later version">
        For now Schola prepares the weekly email of the coming week&apos;s offerings, and you send it from your own email
        program. These choices say when it should be ready and whom it comes from.
      </Notice>
      <CheckboxField
        label="Prepare a weekly email of the coming week's offerings"
        checked={value.weeklyEmailEnabled}
        onChange={e => set('weeklyEmailEnabled', e.target.checked)}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Day of the week" value={String(value.weeklyEmailDay)}
          onChange={e => set('weeklyEmailDay', Number(e.target.value))} error={errors.weeklyEmailDay}>
          {WEEKDAY_NAMES.map((d, i) => <option key={d} value={i}>{d}</option>)}
        </SelectField>
        <TextField label="Time of day" type="time" help="For example 5:00 PM." value={value.weeklyEmailTime}
          onChange={e => set('weeklyEmailTime', e.target.value)} error={errors.weeklyEmailTime} />
      </div>
      <TextField label="From name" optional help="The name people see, for example Example Lifelong Learning."
        value={value.fromName ?? ''} onChange={e => set('fromName', e.target.value || undefined)} />
      <TextField label="Replies go to" optional type="email" help="An email address, for example office@example.org."
        value={value.replyTo ?? ''} onChange={e => set('replyTo', e.target.value || undefined)} error={errors.replyTo} />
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
