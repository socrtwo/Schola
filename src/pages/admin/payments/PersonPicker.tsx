/** Find and choose one person by typing part of their name (or email/phone digits). */
import { useId, useMemo, useState } from 'react';
import type { Person } from '../../../core/model';
import { useCanSeeEmail, usePermission } from '../../../core/react';
import { TextField } from '../../../ui';
import { byName, matchesPerson, personDetail, personName } from '../people/shared';

interface Props {
  people: readonly Person[];
  value: Person | null;
  onChange: (p: Person | null) => void;
  error?: string;
  label?: string;
}

export function PersonPicker({ people, value, onChange, error, label = 'Person' }: Props) {
  const showContact = usePermission('people.viewContact');
  const showEmail = useCanSeeEmail();
  const [query, setQuery] = useState('');
  const listId = useId();
  const matches = useMemo(() => {
    if (!query.trim()) return [];
    return people.filter(p => !p.mergedIntoId && matchesPerson(p, query, showContact, showEmail)).sort(byName).slice(0, 8);
  }, [people, query, showContact, showEmail]);

  if (value) {
    return (
      <div>
        <p className="field-label">{label}</p>
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-gray-400 px-3 py-2">
          <span className="text-base text-gray-900">
            <span className="font-semibold">{personName(value)}</span> <span className="text-gray-700">({personDetail(value, showContact, showEmail)})</span>
          </span>
          <button type="button" className="btn-ghost min-h-[44px] text-base" onClick={() => { onChange(null); setQuery(''); }}>Choose someone else</button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <TextField
        label={label}
        type="search"
        autoComplete="off"
        help={showContact ? 'Type part of their name, email or phone number, then choose them from the list.'
          : showEmail ? 'Type part of their name or email, then choose them from the list.'
          : 'Type part of their name, then choose them from the list.'}
        value={query}
        onChange={e => setQuery(e.target.value)}
        error={error}
        aria-controls={listId}
      />
      <div id={listId} aria-live="polite">
        {query.trim() && matches.length === 0 && <p className="text-base text-gray-800 mt-2">No one matches “{query.trim()}”.</p>}
        {matches.length > 0 && (
          <ul className="mt-2 divide-y divide-gray-200 rounded-lg border border-gray-300" aria-label="Matching people">
            {matches.map(p => (
              <li key={p.id}>
                <button type="button" className="w-full text-left px-3 min-h-[44px] py-2 text-base hover:bg-blue-50 focus-visible:bg-blue-50" onClick={() => onChange(p)}>
                  <span className="font-semibold">{personName(p)}</span> <span className="text-gray-700">({personDetail(p, showContact, showEmail)})</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
