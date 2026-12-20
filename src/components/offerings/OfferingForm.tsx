import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { DomainError } from '../../domain/errors';
import { centsToDecimal, parseMoney } from '../../domain/money';
import { formatDate, isISODate, localISODate } from '../../domain/text';
import { OFFERING_FORMATS, type Course, type OfferingFormat } from '../../domain/types';
import { addCourse, isSafeImageUrl, updateCourse, type CourseInput } from '../../store/courses';
import { enrolledCount } from '../../store/enrollments';
import { tryMutate, useDb } from '../../store/hooks';
import {
  ConfirmDialog, Modal, MoneyField, Notice, SelectField, TextAreaField, TextField, useToast,
} from '../../ui';
import { OfferingPicture } from './OfferingPicture';
import {
  clockMinutes, FORMAT_LABELS, formatTimeRange, normalizeClock, parseTimeRange, WEEKDAYS, weekdayOf,
} from './shared';

export type OfferingFormMode =
  | { kind: 'add' }
  | { kind: 'edit'; course: Course }
  /** A new offering that starts as a copy of an existing one (for the next term). */
  | { kind: 'copy'; source: Course };

type Field =
  | 'title' | 'code' | 'format' | 'category' | 'term' | 'instructor' | 'location' | 'day' | 'timeStart' | 'timeEnd'
  | 'startDate' | 'weeks' | 'capacity' | 'fee' | 'door' | 'description' | 'imageUrl';

type Values = Record<Field, string>;
type Errors = Partial<Record<Field, string>>;

/** Which box each refusal from the data layer belongs next to. */
const FIELD_FOR_CODE: Record<string, Field> = {
  'title-required': 'title',
  'code-in-use': 'code',
  'bad-capacity': 'capacity',
  'bad-amount': 'fee',
  'bad-weeks': 'weeks',
  'bad-date': 'startDate',
  'bad-image': 'imageUrl',
  'bad-format': 'format',
};

const FIELDS: Field[] = [
  'title', 'code', 'format', 'category', 'term', 'instructor', 'location', 'day', 'timeStart', 'timeEnd',
  'startDate', 'weeks', 'capacity', 'fee', 'door', 'description', 'imageUrl',
];

interface Start {
  values: Values;
  /** Time text already on record that is not clock times ("Mornings"); kept as written unless replaced. */
  timeAsWritten: string;
}

function initial(mode: OfferingFormMode, defaultTerm: string): Start {
  if (mode.kind === 'add') {
    return {
      timeAsWritten: '',
      values: {
        title: '', code: '', format: 'course', category: '', term: defaultTerm, instructor: '', location: '',
        day: '', timeStart: '', timeEnd: '', startDate: '', weeks: '1', capacity: '', fee: '', door: '',
        description: '', imageUrl: '',
      },
    };
  }
  const c = mode.kind === 'edit' ? mode.course : mode.source;
  const range = parseTimeRange(c.time);
  return {
    timeAsWritten: range ? '' : c.time.trim(),
    values: {
      title: c.title,
      code: mode.kind === 'copy' ? '' : c.code,
      format: c.format, category: c.category, term: c.term, instructor: c.instructor, location: c.location,
      day: c.day, timeStart: range?.start ?? '', timeEnd: range?.end ?? '', startDate: c.startDate,
      weeks: String(c.weeks), capacity: String(c.capacity),
      fee: centsToDecimal(c.feeCents), door: centsToDecimal(c.doorPriceCents),
      description: c.description, imageUrl: c.imageUrl ?? '',
    },
  };
}

/** A whole number typed by a person ("20", " 8 "), or null. */
function parseWhole(text: string): number | null {
  const s = text.trim();
  if (!/^\d{1,7}$/.test(s)) return null;
  return Number(s);
}

/** The date of the last weekly meeting, as an ISO date. */
function lastMeeting(startDate: string, weeks: number): string {
  const [y, m, d] = startDate.split('-').map(Number);
  return localISODate(new Date(y, m - 1, d + (weeks - 1) * 7));
}

const weekdayOfDate = (iso: string): string => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long' });
};

interface Props {
  mode: OfferingFormMode;
  onClose: () => void;
  /** Called after the device confirmed the save. */
  onSaved: (course: Course) => void;
}

/** Add, edit or copy an offering. Every field of the catalog entry can be set here. */
export function OfferingForm({ mode, onClose, onSaved }: Props) {
  const db = useDb();
  const toast = useToast();
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);

  const [start] = useState(() => initial(mode, db.settings.termLabel));
  const [values, setValues] = useState<Values>(start.values);
  const [timeAsWritten, setTimeAsWritten] = useState(start.timeAsWritten);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const editing = mode.kind === 'edit' ? mode.course : null;
  const enrolled = editing ? enrolledCount(db, editing.id) : 0;

  const set = (field: Field) => (e: { target: { value: string } }) => {
    const value = e.target.value;
    setValues(v => ({ ...v, [field]: value }));
  };

  const dirty = timeAsWritten !== start.timeAsWritten || FIELDS.some(f => values[f] !== start.values[f]);

  // After a refused save, put the cursor in the first box that has a problem.
  useEffect(() => {
    if (attempt === 0) return;
    const target = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
      ?? formRef.current?.querySelector<HTMLElement>('[data-form-error]');
    target?.focus();
  }, [attempt]);

  const terms = useMemo(() => distinct(db.courses.map(c => c.term)), [db.courses]);
  const categories = useMemo(() => distinct(db.courses.map(c => c.category)), [db.courses]);
  const dayIsUnusual = values.day !== '' && !(WEEKDAYS as readonly string[]).includes(values.day);

  const capacityNow = parseWhole(values.capacity);
  const belowEnrolled = editing !== null && capacityNow !== null && capacityNow >= 1 && capacityNow < enrolled;

  // Things worth a second look that do not stop the save.
  const weeksNow = parseWhole(values.weeks);
  const dateOk = isISODate(values.startDate);
  const dayNamed = weekdayOf(values.day);
  const dateWeekday = dateOk ? weekdayOfDate(values.startDate) : '';
  const dayMismatch = dateOk && dayNamed !== null && dayNamed !== dateWeekday;
  const runsUntil = dateOk && weeksNow !== null && weeksNow > 1 && weeksNow <= 104
    ? lastMeeting(values.startDate, weeksNow) : '';

  const pictureAddress = values.imageUrl.trim();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found: Errors = {};
    setFormError(null);

    if (!values.title.trim()) found.title = 'Enter a title for the offering.';

    const startTime = values.timeStart.trim() ? normalizeClock(values.timeStart) : '';
    const endTime = values.timeEnd.trim() ? normalizeClock(values.timeEnd) : '';
    if (startTime === null) found.timeStart = 'That is not a time of day. Enter it like 10:00 AM.';
    if (endTime === null) found.timeEnd = 'That is not a time of day. Enter it like 12:00 PM.';
    if (startTime === '' && endTime) found.timeStart = 'Enter the start time as well, or clear the end time.';
    if (startTime && endTime) {
      const from = clockMinutes(startTime) ?? 0;
      const to = clockMinutes(endTime) ?? 0;
      if (to === from) found.timeEnd = 'The end time is the same as the start time. Enter a later end time, or clear it.';
      else if (to < from) found.timeEnd = 'The end time is before the start time. Enter an end time that is later than the start.';
    }

    const startDate = values.startDate.trim();
    if (startDate && !isISODate(startDate)) found.startDate = 'The start date is not a real date.';

    const weeks = parseWhole(values.weeks);
    if (values.weeks.trim() === '') found.weeks = 'Enter how many weeks it runs (1 for a single session).';
    else if (weeks === null || weeks < 1 || weeks > 104) found.weeks = 'Number of weeks must be a whole number from 1 to 104.';

    const capacity = parseWhole(values.capacity);
    if (values.capacity.trim() === '') found.capacity = 'Enter how many people the class can take.';
    else if (capacity === null || capacity < 1 || capacity > 100000) found.capacity = 'Capacity must be a whole number of at least 1.';

    const feeCents = parseMoney(values.fee);
    if (values.fee.trim() === '') found.fee = 'Enter the fee. Enter 0 if the offering is free.';
    else if (feeCents === null) found.fee = 'That is not an amount of money. Enter the fee like 85 or 85.00.';

    const doorPriceCents = values.door.trim() === '' ? 0 : parseMoney(values.door);
    if (doorPriceCents === null) found.door = 'That is not an amount of money. Enter the door price like 15 or 15.00, or leave it blank.';

    if (!isSafeImageUrl(pictureAddress)) {
      found.imageUrl = 'This picture address cannot be used. It must be a web address that starts with https:// — or clear the box to have no picture.';
    }

    if (Object.keys(found).length > 0 || startTime === null || endTime === null
      || capacity === null || weeks === null || feeCents === null || doorPriceCents === null) {
      setErrors(found);
      setAttempt(n => n + 1);
      return;
    }

    const input: CourseInput = {
      code: values.code, title: values.title, instructor: values.instructor, day: values.day,
      time: startTime ? formatTimeRange(startTime, endTime) : timeAsWritten,
      location: values.location, capacity, term: values.term, category: values.category,
      feeCents, doorPriceCents, description: values.description, imageUrl: pictureAddress,
      format: values.format as OfferingFormat, weeks, startDate,
    };

    const out = tryMutate(draft => (editing ? updateCourse(draft, editing.id, input) : addCourse(draft, input)));
    if (out.ok) {
      toast.success(editing ? `Saved the changes to “${out.value.title}”.` : `Added “${out.value.title}” to the offerings.`);
      onSaved(out.value);
      return;
    }
    // The data layer refused it. Its reasons belong next to a box; anything else (a full device) goes at the top.
    const field = out.cause instanceof DomainError ? FIELD_FOR_CODE[out.cause.code] : undefined;
    if (field) {
      setErrors({ [field]: out.error });
    } else {
      setErrors({});
      setFormError(out.error);
    }
    setAttempt(n => n + 1);
  };

  const requestClose = () => {
    if (dirty) setConfirmDiscard(true);
    else onClose();
  };

  const title = mode.kind === 'edit' ? `Edit “${mode.course.title}”`
    : mode.kind === 'copy' ? 'Copy as a new offering'
      : 'Add an offering';

  return (
    <>
      <Modal
        title={title}
        size="xl"
        onClose={requestClose}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={requestClose}>Cancel</button>
            <button type="submit" form={formId} className="btn-primary">
              {editing ? 'Save changes' : 'Add offering'}
            </button>
          </>
        }
      >
        <form id={formId} ref={formRef} onSubmit={submit} noValidate className="space-y-5">
          {mode.kind === 'copy' && (
            <Notice tone="info" title={`This starts as a copy of “${mode.source.title}”.`}>
              Check the term, the start date and the fee, and give it its own code if you use codes.
              Enrollments, payments, attendance and attached files are not copied.
            </Notice>
          )}

          {formError && (
            <div data-form-error tabIndex={-1} className="outline-none">
              <Notice tone="danger" title="This offering was not saved.">{formError}</Notice>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <TextField
              className="sm:col-span-2"
              label="Title"
              value={values.title}
              onChange={set('title')}
              error={errors.title}
              autoComplete="off"
              data-autofocus
            />
            <TextField
              label="Code"
              optional
              help="Short catalog code, such as ART-04."
              value={values.code}
              onChange={set('code')}
              error={errors.code}
              autoComplete="off"
              autoCapitalize="characters"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <SelectField label="Format" value={values.format} onChange={set('format')} error={errors.format}>
              {OFFERING_FORMATS.map(f => <option key={f} value={f}>{FORMAT_LABELS[f]}</option>)}
            </SelectField>
            <TextField
              label="Category"
              optional
              help="For example Arts, History."
              value={values.category}
              onChange={set('category')}
              list={`${formId}-categories`}
              autoComplete="off"
            />
            <TextField
              label="Term"
              optional
              help="For example Fall 2026."
              value={values.term}
              onChange={set('term')}
              list={`${formId}-terms`}
              autoComplete="off"
            />
            <datalist id={`${formId}-categories`}>{categories.map(c => <option key={c} value={c} />)}</datalist>
            <datalist id={`${formId}-terms`}>{terms.map(t => <option key={t} value={t} />)}</datalist>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <TextField
              label="Instructor"
              optional
              value={values.instructor}
              onChange={set('instructor')}
              autoComplete="off"
            />
            <TextField
              label="Location"
              optional
              help="Building and room."
              value={values.location}
              onChange={set('location')}
              autoComplete="off"
            />
          </div>

          <fieldset className="border border-gray-300 rounded-xl p-4">
            <legend className="px-1 text-base font-semibold text-gray-900">When it meets</legend>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <SelectField label="Day" optional help="Leave as “To be announced” if it is not settled." value={values.day} onChange={set('day')}>
                <option value="">To be announced</option>
                {WEEKDAYS.map(d => <option key={d} value={d}>{d}</option>)}
                {dayIsUnusual && <option value={values.day}>{values.day}</option>}
              </SelectField>
              <TextField
                label="Start time"
                optional
                help="For example 10:00 AM."
                type="time"
                value={values.timeStart}
                onChange={set('timeStart')}
                error={errors.timeStart}
              />
              <TextField
                label="End time"
                optional
                help="Must be later than the start time."
                type="time"
                value={values.timeEnd}
                onChange={set('timeEnd')}
                error={errors.timeEnd}
              />
            </div>
            {timeAsWritten && (
              <div className="mt-3">
                <Notice
                  tone="warning"
                  title={`The time on record is written as “${timeAsWritten}”.`}
                  action={
                    <button type="button" className="btn-secondary" onClick={() => setTimeAsWritten('')}>
                      Remove this time
                    </button>
                  }
                >
                  Schola cannot read that as a start and an end time, so the boxes above are empty. It stays as
                  written unless you enter a start time, which replaces it.
                </Notice>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
              <TextField
                label="Start date"
                optional
                help="Date of the first meeting."
                type="date"
                value={values.startDate}
                onChange={set('startDate')}
                error={errors.startDate}
              />
              <TextField
                label="Number of weeks"
                help="Enter 1 for a single session."
                inputMode="numeric"
                value={values.weeks}
                onChange={set('weeks')}
                error={errors.weeks}
                autoComplete="off"
              />
              <div aria-live="polite" className="space-y-2 sm:pt-7">
                {runsUntil && (
                  <p className="text-base text-gray-900">
                    Last meeting: <strong>{formatDate(runsUntil)}</strong>
                  </p>
                )}
                {dayMismatch && (
                  <Caution>
                    {formatDate(values.startDate)} is a {dateWeekday}, but the day chosen is {dayNamed}.
                    Check the start date or the day.
                  </Caution>
                )}
              </div>
            </div>
          </fieldset>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <TextField
                label="Capacity"
                help="The most people the class can take."
                inputMode="numeric"
                value={values.capacity}
                onChange={set('capacity')}
                error={errors.capacity}
                autoComplete="off"
              />
              <div aria-live="polite">
                {belowEnrolled && (
                  <Caution>
                    {enrolled} {enrolled === 1 ? 'person is' : 'people are'} already enrolled, which is more than this.
                    You can still save: nobody is removed, the class will show as full, and nobody new can
                    register until places open up.
                  </Caution>
                )}
              </div>
            </div>
            <MoneyField
              label="Fee"
              help={editing
                ? 'In dollars. Changing the fee affects new enrollments only; people already enrolled keep the fee they were charged.'
                : 'In dollars, for the whole offering. Enter 0 if it is free.'}
              value={values.fee}
              onChange={set('fee')}
              error={errors.fee}
            />
            <MoneyField
              label="Door price"
              optional
              help="In dollars, for one walk-in visit. Leave blank if walk-ins do not pay at the door."
              value={values.door}
              onChange={set('door')}
              error={errors.door}
            />
          </div>

          <TextAreaField
            label="Description"
            optional
            help="Shown on the registration form and on posters."
            rows={4}
            value={values.description}
            onChange={set('description')}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start">
            <TextField
              className="sm:col-span-2"
              label="Picture address"
              optional
              help="The web address of a picture for this offering. It must start with https://"
              inputMode="url"
              value={values.imageUrl}
              onChange={set('imageUrl')}
              error={errors.imageUrl}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
            <div>
              <p className="field-label">Picture preview</p>
              {pictureAddress ? (
                <OfferingPicture
                  url={pictureAddress}
                  title={values.title.trim() || 'this offering'}
                  className="w-full min-h-[7rem] max-h-40 rounded-lg"
                />
              ) : (
                <p className="text-sm text-gray-700">No picture address entered. The offering will be shown without a picture.</p>
              )}
            </div>
          </div>
        </form>
      </Modal>

      {confirmDiscard && (
        <ConfirmDialog
          title="Close without saving?"
          confirmLabel="Close without saving"
          cancelLabel="Keep editing"
          destructive
          onConfirm={onClose}
          onCancel={() => setConfirmDiscard(false)}
        >
          <p>What you typed on this form has not been saved and will be lost.</p>
        </ConfirmDialog>
      )}
    </>
  );
}

/** A warning that does not stop the save. Says so in words, not only with colour. */
function Caution({ children }: { children: ReactNode }) {
  return (
    <p className="mt-1.5 text-sm text-amber-950 font-semibold flex items-start gap-1.5">
      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
      <span><span className="sr-only">Please check: </span>{children}</span>
    </p>
  );
}

function distinct(values: string[]): string[] {
  return [...new Set(values.map(v => v.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}
