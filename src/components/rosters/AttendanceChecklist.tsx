import { useId } from 'react';
import { fullName } from '../../domain/text';
import type { Student } from '../../domain/types';
import { DemoBadge } from '../../ui';
import { contactParts } from './people';

export interface AttendanceRow {
  student: Student;
  /**
   * How this person relates to the meeting on the form:
   *  - `roster`: enrolled, and counted for this meeting.
   *  - `left`: on this meeting's saved record, but no longer enrolled in the class.
   *  - `joined-later`: enrolled now, but not on this meeting's saved record. They are not
   *    counted as absent for it; ticking them adds them to the record.
   */
  standing: 'roster' | 'left' | 'joined-later';
  /** For `joined-later`: the day their enrollment was recorded, e.g. "Sep 5, 2025". */
  enrolledOn?: string;
}

interface Props {
  rows: AttendanceRow[];
  /** Detail that tells apart people who share a name (student id → text). */
  details: Map<string, string>;
  present: ReadonlySet<string>;
  onToggle: (studentId: string) => void;
  /** Id of the element that names the group ("Who is present?"). */
  labelledBy: string;
}

/**
 * The roster as a tick list: one row per person, identified by their record
 * (never by name), with their contact details. The whole row is the label of
 * its checkbox, so it can be ticked anywhere along the line.
 */
export default function AttendanceChecklist({ rows, details, present, onToggle, labelledBy }: Props) {
  const base = useId();
  return (
    <div role="group" aria-labelledby={labelledBy}>
      <ul className="border border-gray-300 rounded-xl divide-y divide-gray-200 overflow-hidden">
        {rows.map(({ student, standing, enrolledOn }, i) => {
          const checked = present.has(student.id);
          const nameId = `${base}-name-${i}`;
          const infoId = `${base}-info-${i}`;
          const detail = details.get(student.id);
          const contact = contactParts(student);
          // Someone who joined after the record was saved is not absent from it: they are simply not on it.
          const word = checked ? 'Present' : standing === 'joined-later' ? 'Not counted' : 'Absent';
          return (
            <li key={student.id}>
              <label className={`flex items-start gap-3 px-4 py-3 min-h-[3.25rem] cursor-pointer ${checked ? 'bg-green-50' : 'bg-white hover:bg-gray-50'}`}>
                <input
                  type="checkbox"
                  className="checkbox mt-0.5"
                  checked={checked}
                  onChange={() => onToggle(student.id)}
                  aria-labelledby={nameId}
                  aria-describedby={infoId}
                />
                <span className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-4 gap-y-0.5">
                  <span id={nameId} className="text-base font-semibold text-gray-900 break-words">
                    {fullName(student) || '(no name)'}
                    {detail && <>{' '}<span className="font-normal">({detail})</span></>}
                  </span>
                  <span id={infoId} className="text-sm text-gray-800 break-words">
                    {contact.length > 0 ? contact.join(' · ') : 'No contact details on file'}
                    {detail && <span className="block text-amber-900 font-medium">Shares a name with someone else on this roster</span>}
                    {standing === 'left' && (
                      <span className="block text-amber-900 font-medium">No longer enrolled, but was on the roster for this meeting</span>
                    )}
                    {standing === 'joined-later' && (
                      <span className="block text-amber-900 font-medium">
                        Joined the class after this meeting was recorded{enrolledOn ? ` (enrolled ${enrolledOn})` : ''}.
                        Not counted as absent. Tick only if they were at this meeting.
                      </span>
                    )}
                  </span>
                </span>
                {student.demo && <DemoBadge />}
                <span aria-hidden="true" className={`shrink-0 w-[5.5rem] text-right text-sm font-semibold ${checked ? 'text-green-800' : 'text-gray-700'}`}>
                  {word}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
