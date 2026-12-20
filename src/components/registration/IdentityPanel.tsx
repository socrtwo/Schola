import { Users } from 'lucide-react';
import { formatPhone, fullName } from '../../domain/text';
import type { Course, Db, Student } from '../../domain/types';
import { enrollmentsOf } from '../../store/enrollments';
import type { StudentMatches } from '../../store/students';
import { FieldError } from './layout';

/** The registrar's answer: an existing person's id, 'new', or '' while undecided. */
export type IdentityValue = string;
export const NEW_PERSON = 'new';

interface Props {
  db: Db;
  /** The name typed from the paper form. */
  name: string;
  matches: StudentMatches;
  value: IdentityValue;
  /** `value` was preselected by the screen and has not been confirmed or changed by the registrar. */
  suggested: boolean;
  onChange: (value: IdentityValue) => void;
  error?: string;
}

const BASIS_TEXT = {
  email: 'Same email address as on this form',
  phone: 'Same phone number as on this form',
  dob: 'Same date of birth as on this form',
} as const;

/** The details that tell one "Pat Smith" from another. */
function detailsOf(db: Db, s: Student, courses: Map<string, Course>): string[] {
  const lines: string[] = [];
  lines.push(s.email ? `Email: ${s.email}` : 'No email on file');
  lines.push(s.phone ? `Phone: ${formatPhone(s.phone)}` : 'No phone on file');
  const place = [s.city, s.state].filter(Boolean).join(', ');
  if (place) lines.push(`City: ${place}`);
  if (s.dob) lines.push(`Born: ${s.dob.slice(0, 4)}`);
  const titles = enrollmentsOf(db, s.id).map(e => courses.get(e.courseId)?.title).filter((t): t is string => !!t);
  if (titles.length > 0) {
    const shown = titles.slice(0, 3).join(', ');
    lines.push(`Enrolled in: ${shown}${titles.length > 3 ? ` and ${titles.length - 3} more` : ''}`);
  }
  return lines;
}

/**
 * Staff only. Shown when the directory already holds someone with the name on
 * the paper form. A shared name never proves it is the same person, so the
 * registrar has to say who this is before the form can be saved.
 */
export function IdentityPanel({ db, name, matches, value, suggested, onChange, error }: Props) {
  const { sameName, strong } = matches;
  const courses = new Map(db.courses.map(c => [c.id, c]));
  const basisOf = new Map(strong.map(m => [m.student.id, m.basis]));
  const count = sameName.length;

  const optionClass = (checked: boolean): string =>
    `flex items-start gap-3 p-4 rounded-xl border-2 cursor-pointer bg-white ${checked ? 'border-blue-700 ring-2 ring-blue-200' : 'border-gray-400 hover:border-blue-500'}`;

  return (
    <section id="reg-identity" aria-labelledby="reg-identity-heading" className="rounded-xl border-2 border-amber-500 bg-amber-50 p-5">
      <h2 id="reg-identity-heading" className="text-xl font-bold text-gray-900 flex items-start gap-2">
        <Users className="w-6 h-6 mt-0.5 shrink-0 text-amber-800" aria-hidden="true" />
        Already in the directory with this name
      </h2>
      <p className="mt-2 text-base text-gray-900">
        {count === 1
          ? <>One person named <strong>{name}</strong> is already in the directory.</>
          : <>{count} people named <strong>{name}</strong> are already in the directory.</>}
        {' '}Two people can share a name, so compare the details with the paper form and say who this registration is for.
      </p>

      <fieldset
        className="mt-4"
        role="radiogroup"
        aria-required="true"
        aria-labelledby="reg-identity-legend"
        aria-describedby={error ? 'reg-identity-error' : undefined}
      >
        <legend id="reg-identity-legend" className="field-label">Who is this registration for?</legend>
        <div className="space-y-3 mt-1">
          {sameName.map(s => {
            const checked = value === s.id;
            const basis = basisOf.get(s.id);
            return (
              <label key={s.id} className={optionClass(checked)}>
                <input
                  type="radio"
                  name="reg-identity"
                  className="w-6 h-6 mt-0.5 shrink-0 accent-blue-700"
                  value={s.id}
                  checked={checked}
                  onChange={() => onChange(s.id)}
                />
                <span className="min-w-0">
                  <span className="block text-base font-semibold text-gray-900">
                    This is the same person: {fullName(s)}
                  </span>
                  <span className="block mt-1 text-base text-gray-800 break-words">
                    {detailsOf(db, s, courses).map((line, i) => (
                      <span key={line} className="block">{i > 0 && <span className="sr-only">; </span>}{line}</span>
                    ))}
                  </span>
                  {basis && (
                    <span className="block mt-1 text-base font-semibold text-green-900">
                      <span className="sr-only">; </span>{BASIS_TEXT[basis]}
                      {suggested && checked && ' — selected for you. Please check it is right.'}
                    </span>
                  )}
                </span>
              </label>
            );
          })}
          <label className={optionClass(value === NEW_PERSON)}>
            <input
              type="radio"
              name="reg-identity"
              className="w-6 h-6 mt-0.5 shrink-0 accent-blue-700"
              value={NEW_PERSON}
              checked={value === NEW_PERSON}
              onChange={() => onChange(NEW_PERSON)}
            />
            <span className="text-base font-semibold text-gray-900">A different person — create a new record</span>
          </label>
        </div>
      </fieldset>
      <FieldError id="reg-identity-error" message={error} />
    </section>
  );
}
