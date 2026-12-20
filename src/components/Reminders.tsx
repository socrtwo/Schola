import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CalendarClock, ClipboardList, Mail, Users } from 'lucide-react';
import { DomainError } from '../domain/errors';
import { formatDate } from '../domain/text';
import { tryMutate, useDb } from '../store/hooks';
import { updateSettings } from '../store/misc';
import { Notice, PageHeader, TabPanel, Tabs, TextField, useToast, type TabDef } from '../ui';
import { ComposeTab } from './reminders/ComposeTab';
import { ContactsTab } from './reminders/ContactsTab';
import { LogTab } from './reminders/LogTab';
import { nextDue } from './reminders/recipients';

type Tab = 'compose' | 'contacts' | 'log';

const TABS: TabDef<Tab>[] = [
  { id: 'compose', label: 'Compose', icon: <Mail className="w-5 h-5" aria-hidden="true" /> },
  { id: 'contacts', label: 'Contact list', icon: <Users className="w-5 h-5" aria-hidden="true" /> },
  { id: 'log', label: 'Reminder log', icon: <ClipboardList className="w-5 h-5" aria-hidden="true" /> },
];

const TABS_ID = 'reminders';

/** Prepare class reminders, keep the walk-in contact list, and record which reminders were prepared. */
export default function Reminders() {
  const [tab, setTab] = useState<Tab>('compose');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reminders"
        description="Prepare an email or text-message reminder for the people in a class, for individual people, and for walk-in contacts."
      />

      <Notice tone="info" title="Schola prepares messages. It does not send them.">
        It writes the message and hands it to the mail or text-message app on this device, or copies it for you
        to paste. Nothing goes out until you press Send in that app, and Schola cannot know whether a message
        was sent or whether it arrived.
      </Notice>

      <ReminderSchedule />

      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Reminders sections" idBase={TABS_ID} />

      {/* Compose stays in place while another tab is open, so a half-written message is not lost. */}
      <div hidden={tab !== 'compose'}>
        <TabPanel idBase={TABS_ID} id="compose"><ComposeTab /></TabPanel>
      </div>
      {tab === 'contacts' && <TabPanel idBase={TABS_ID} id="contacts"><ContactsTab /></TabPanel>}
      {tab === 'log' && <TabPanel idBase={TABS_ID} id="log"><LogTab /></TabPanel>}
    </div>
  );
}

function dueWords(days: number): string {
  if (days === 0) return 'that is today';
  if (days === 1) return 'that is tomorrow';
  if (days > 1) return `in ${days} days`;
  if (days === -1) return 'that was yesterday, so one is overdue';
  return `that was ${-days} days ago, so one is overdue`;
}

/** When the next reminder is due, and how many days to leave between reminders. */
function ReminderSchedule() {
  const db = useDb();
  const toast = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const stored = db.settings.reminderCadenceDays;
  const [days, setDays] = useState(String(stored));
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Another window may change the interval; follow it unless the person is part-way through typing a new one.
  const lastStored = useRef(stored);
  useEffect(() => {
    if (lastStored.current !== stored) {
      setDays(current => (current === String(lastStored.current) ? String(stored) : current));
      lastStored.current = stored;
    }
  }, [stored]);

  useEffect(() => {
    if (attempt > 0) formRef.current?.querySelector<HTMLElement>('input')?.focus();
  }, [attempt]);

  const due = nextDue(db.reminderLog, stored);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = days.trim();
    if (!/^\d{1,4}$/.test(text)) {
      setError('Enter a whole number of days from 1 to 60.');
      setAttempt(n => n + 1);
      return;
    }
    const out = tryMutate(draft => updateSettings(draft, { reminderCadenceDays: Number(text) }));
    if (out.ok) {
      setError(null);
      setDays(String(out.value.reminderCadenceDays));
      toast.success(`Reminders are now due every ${out.value.reminderCadenceDays} ${out.value.reminderCadenceDays === 1 ? 'day' : 'days'}.`);
      return;
    }
    setError(out.cause instanceof DomainError ? out.error : `The interval was not saved. ${out.error}`);
    setAttempt(n => n + 1);
  };

  return (
    <section aria-labelledby="reminder-schedule" className="card">
      <h2 id="reminder-schedule" className="text-lg font-bold text-gray-900 flex items-center gap-2">
        <CalendarClock className="w-5 h-5 shrink-0" aria-hidden="true" />When the next reminder is due
      </h2>
      <div className="mt-3 grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <p className="text-base text-gray-900" role="status" aria-live="polite">
          {due.lastPreparedAt === null || due.dueDate === null || due.daysUntilDue === null ? (
            <>No reminder has been recorded yet. After you prepare one, press “Record this reminder as prepared” on the Compose tab and the next due date will show here.</>
          ) : (
            <>
              The last reminder on record was prepared on {new Date(due.lastPreparedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}.{' '}
              <strong>The next one is due {formatDate(due.dueDate)}</strong> — {dueWords(due.daysUntilDue)}.
            </>
          )}
        </p>
        <form ref={formRef} onSubmit={submit} noValidate className="flex flex-wrap items-end gap-3">
          <TextField
            className="w-full sm:w-64"
            label="Days between reminders"
            help="From 1 to 60. Use 7 for weekly."
            inputMode="numeric"
            value={days}
            onChange={e => setDays(e.target.value)}
            error={error}
            autoComplete="off"
          />
          <button type="submit" className={`btn-secondary ${error ? 'self-center' : ''}`}>Save interval</button>
        </form>
      </div>
    </section>
  );
}
