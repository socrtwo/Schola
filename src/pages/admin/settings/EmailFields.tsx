/** What Schola sends and prints for the school, and in whose name. */
import { DAILY_LIMIT } from '../../../core/mail/types';
import type { CommunicationSettings } from '../../../core/model';
import type { FieldErrors } from '../../../core/settingsRules';
import { CheckboxField, SelectField, TextAreaField, TextField } from '../../../ui';
import { WEEKDAY_NAMES, WholeNumberField } from './fields';

export function EmailFields({ value, onChange, errors = {} }: {
  value: CommunicationSettings;
  onChange: (next: CommunicationSettings) => void;
  errors?: FieldErrors;
}) {
  const set = <K extends keyof CommunicationSettings>(k: K, v: CommunicationSettings[K]) => {
    const next = { ...value, [k]: v };
    if (v === undefined) delete next[k];
    onChange(next);
  };
  const Part = 'text-xl font-semibold text-gray-900';
  return (
    <div className="space-y-8">
      <section className="space-y-4" aria-labelledby="mail-confirm">
        <h2 id="mail-confirm" className={Part}>Confirmations</h2>
        <CheckboxField label="Email everybody who registers, also on paper or by phone" checked={value.confirmations !== false}
          help="Letters for those who registered on paper, by phone or in person are made on the Confirmations screen."
          onChange={e => set('confirmations', e.target.checked ? undefined : false)} />
        <CheckboxField label="With a calendar file of their classes" checked={value.confirmationCalendar !== false}
          onChange={e => set('confirmationCalendar', e.target.checked ? undefined : false)} />
        <TextAreaField label="Words of your own, in emails and letters" optional rows={3} value={value.confirmationNote ?? ''}
          help="For example: Please come ten minutes early on the first day." onChange={e => set('confirmationNote', e.target.value || undefined)} />
        <TextField label="Letters are signed by" optional help="For example: Robin Example, Registrar. There is room above it to sign by hand." value={value.signedBy ?? ''}
          onChange={e => set('signedBy', e.target.value || undefined)} />
      </section>

      <section className="space-y-4" aria-labelledby="mail-weekly">
        <h2 id="mail-weekly" className={Part}>Weekly email</h2>
        <CheckboxField label="Send the weekly email by itself" checked={value.weeklyEmailEnabled}
          help="Everything that meets in the coming week, to everybody on the mailing list. Only when sending is switched on; otherwise you send it from the Emails screen."
          onChange={e => set('weeklyEmailEnabled', e.target.checked)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Day of the week" value={String(value.weeklyEmailDay)}
            onChange={e => set('weeklyEmailDay', Number(e.target.value))} error={errors.weeklyEmailDay}>
            {WEEKDAY_NAMES.map((d, i) => <option key={d} value={i}>{d}</option>)}
          </SelectField>
          <TextField label="Time of day" type="time" help="For example 5:00 PM." value={value.weeklyEmailTime}
            onChange={e => set('weeklyEmailTime', e.target.value)} error={errors.weeklyEmailTime} />
        </div>
      </section>

      <section className="space-y-4" aria-labelledby="mail-remind">
        <h2 id="mail-remind" className={Part}>Reminders</h2>
        <SelectField label="Remind people of their classes" className="max-w-sm" value={String(value.remindDaysBefore ?? 0)} error={errors.remindDaysBefore}
          help="An email before every meeting, to everybody with a place, sent after 9 in the morning."
          onChange={e => set('remindDaysBefore', Number(e.target.value) || undefined)}>
          <option value="0">No reminders</option>
          <option value="1">The day before</option>
          {[2, 3, 7].map(n => <option key={n} value={n}>{n} days before</option>)}
          {![0, 1, 2, 3, 7].includes(value.remindDaysBefore ?? 0) && <option value={value.remindDaysBefore}>{value.remindDaysBefore} days before</option>}
        </SelectField>
      </section>

      <section className="space-y-4" aria-labelledby="mail-from">
        <h2 id="mail-from" className={Part}>In whose name</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="From name" optional help="The name people see. Empty: the school's name."
            value={value.fromName ?? ''} onChange={e => set('fromName', e.target.value || undefined)} />
          <TextField label="Replies go to" optional type="email" help="For example office@example.org. Empty: the school's email address."
            value={value.replyTo ?? ''} onChange={e => set('replyTo', e.target.value || undefined)} error={errors.replyTo} />
        </div>
        <WholeNumberField label="The most emails a day" optional emptyValue={null} value={value.dailyLimit ?? null} error={errors.dailyLimit}
          help={`Empty: ${DAILY_LIMIT}. Your mail provider has a limit of its own; Google allows about 500 a day for an ordinary account. What is over the limit waits until there is room again.`}
          onValue={n => set('dailyLimit', n === null ? undefined : n)} />
      </section>

      <section className="space-y-4" aria-labelledby="mail-printer">
        <h2 id="mail-printer" className={Part}>The printer</h2>
        <p className="text-base text-gray-800">Whoever prints the posters and the catalog. With an address here, the Posters and Catalog screens can email the files.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Name of the printer" optional value={value.printerName ?? ''} onChange={e => set('printerName', e.target.value || undefined)} />
          <TextField label="Email address of the printer" optional type="email" value={value.printerEmail ?? ''} onChange={e => set('printerEmail', e.target.value || undefined)} error={errors.printerEmail} />
        </div>
      </section>
    </div>
  );
}
