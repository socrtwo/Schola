import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';
import type { Db } from '../../domain/types';
import { sortedStudents, studentById } from '../../store/students';
import { DemoBadge } from '../../ui';
import { matchesPerson, personDetail, personName, plural } from './shared';

interface Props {
  db: Db;
  label: string;
  help?: ReactNode;
  /** Id of the chosen directory record, if any. */
  value: string | undefined;
  onChange: (studentId: string | undefined) => void;
  error?: string | null;
  /** Put the keyboard here when the surrounding dialog opens. */
  autoFocus?: boolean;
}

const MAX_SHOWN = 8;

/**
 * Find one person in the directory by typing part of their name, email or
 * phone. Every result shows a second detail under the name, because two
 * people can share a name and must never be confused.
 */
export function PersonPicker({ db, label, help, value, onChange, error, autoFocus }: Props) {
  const id = useId();
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const changeRef = useRef<HTMLButtonElement>(null);
  // The control that had focus disappears when a choice is made or cleared; send focus to its replacement.
  const focusNext = useRef<'search' | 'change' | null>(null);
  const chosen = studentById(db, value);

  useEffect(() => {
    if (focusNext.current === 'search') searchRef.current?.focus();
    if (focusNext.current === 'change') changeRef.current?.focus();
    focusNext.current = null;
  });

  const matches = useMemo(
    () => (query.trim() ? sortedStudents(db).filter(s => matchesPerson(s, query)) : []),
    [db, query],
  );

  if (chosen) {
    return (
      <div role="group" aria-labelledby={`${id}-label`}>
        <p id={`${id}-label`} className="field-label">{label}</p>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-300 bg-blue-50 px-3 py-2">
          <div className="min-w-0">
            <p className="text-base font-semibold text-gray-900 break-words">
              {personName(chosen)} {chosen.demo && <DemoBadge />}
            </p>
            <p className="text-sm text-gray-800 break-words">{personDetail(chosen)}</p>
          </div>
          <button
            ref={changeRef}
            type="button"
            className="btn-secondary"
            onClick={() => { focusNext.current = 'search'; setQuery(''); onChange(undefined); }}
          >
            Choose someone else
          </button>
        </div>
      </div>
    );
  }

  const typed = query.trim();
  const status = !typed ? ''
    : matches.length === 0 ? `No one in the directory matches “${typed}”.`
    : matches.length > MAX_SHOWN ? `${matches.length} people match. Showing the first ${MAX_SHOWN}; type more to narrow it down.`
    : `${plural(matches.length, 'person matches', 'people match')}. Choose one below.`;
  const describedBy = [`${id}-help`, error ? `${id}-error` : ''].filter(Boolean).join(' ');

  return (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      <p id={`${id}-help`} className="field-help">
        {help ?? 'Type part of their name, email or phone number, then choose them from the list.'}
      </p>
      <input
        ref={searchRef}
        id={id}
        type="search"
        autoComplete="off"
        value={query}
        onChange={e => setQuery(e.target.value)}
        className={`input ${error ? 'input-error' : ''}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        data-autofocus={autoFocus ? '' : undefined}
      />
      {error && (
        <p id={`${id}-error`} className="field-error">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />{error}
        </p>
      )}
      <p className="text-sm text-gray-800 mt-1.5" aria-live="polite">{status}</p>
      {matches.length > 0 && (
        <ul className="mt-2 space-y-1.5" aria-label="People who match">
          {matches.slice(0, MAX_SHOWN).map(s => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => { focusNext.current = 'change'; onChange(s.id); }}
                className="w-full min-h-[44px] text-left rounded-lg border border-gray-500 bg-white px-3 py-2
                           hover:bg-blue-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-300"
              >
                <span className="block text-base font-semibold text-gray-900 break-words">
                  {personName(s)} {s.demo && <DemoBadge />}
                </span>
                <span className="block text-sm text-gray-800 break-words">{personDetail(s)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
