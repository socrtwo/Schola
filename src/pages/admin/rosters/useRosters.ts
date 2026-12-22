import { useMemo } from 'react';
import { assembleRoster, attendanceSheetFields, type Roster } from '../../../core/attendance';
import type { CustomFieldDef, ID, Person } from '../../../core/model';
import { useKeyedQuery } from './useKeyedQuery';

const unique = (ids: (ID | null | undefined)[]): ID[] => [...new Set(ids.filter((x): x is ID => !!x))].sort();

export interface RostersState {
  rosters: Map<ID, Roster>;
  /** Every person record loaded (enrolled people, plus `extraPersonIds`). */
  people: Map<ID, Person>;
  loading: boolean;
  error: string | null;
}

/**
 * Class lists for the given offerings, with the attendance-sheet columns.
 * Only the records needed are read: the offerings' enrollments, the people
 * in them (and the records they were merged into), and their registrations
 * only when a registration field is printed on the sheet.
 */
export function useRosters(
  offeringIds: readonly ID[],
  opts: {
    canViewContact: boolean;
    /** Email addresses only (people.viewEmail). */
    canViewEmail?: boolean;
    customFields: readonly CustomFieldDef[] | undefined;
    extraPersonIds?: readonly ID[];
  },
): RostersState {
  const ids = useMemo(() => unique([...offeringIds]), [offeringIds]);
  const enrollments = useKeyedQuery('enrollments', { where: { offeringId: { in: ids } } });
  const personIds = useMemo(
    () => unique([...enrollments.data.map(e => e.personId), ...(opts.extraPersonIds ?? [])]),
    [enrollments.data, opts.extraPersonIds],
  );
  const people = useKeyedQuery('people', { where: { id: { in: personIds } } });
  const mergeTargets = useMemo(
    () => unique(people.data.map(p => p.mergedIntoId).filter(id => id && !personIds.includes(id))),
    [people.data, personIds],
  );
  const mergedInto = useKeyedQuery('people', { where: { id: { in: mergeTargets } } });
  const needsRegistrations = attendanceSheetFields(opts.customFields, { canViewContact: opts.canViewContact })
    .some(f => f.entity === 'registration');
  const regIds = useMemo(
    () => (needsRegistrations ? unique(enrollments.data.map(e => e.registrationId)) : []),
    [needsRegistrations, enrollments.data],
  );
  const registrations = useKeyedQuery('registrations', { where: { id: { in: regIds } } });

  const rostersAndPeople = useMemo(() => {
    const allPeople = [...people.data, ...mergedInto.data];
    const rosters = new Map<ID, Roster>();
    for (const offeringId of ids) {
      rosters.set(offeringId, assembleRoster({
        offeringId,
        enrollments: enrollments.data,
        people: allPeople,
        registrations: registrations.data,
        customFields: opts.customFields,
        canViewContact: opts.canViewContact,
        canViewEmail: opts.canViewEmail,
      }));
    }
    return { rosters, people: new Map(allPeople.map(p => [p.id, p])) };
  }, [ids, enrollments.data, people.data, mergedInto.data, registrations.data, opts.customFields, opts.canViewContact, opts.canViewEmail]);

  return {
    ...rostersAndPeople,
    loading: enrollments.loading || people.loading || mergedInto.loading || registrations.loading,
    error: enrollments.error ?? people.error ?? mergedInto.error ?? registrations.error,
  };
}
