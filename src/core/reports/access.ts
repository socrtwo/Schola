/** Who may see which records in a report. A server enforces the same; this also keeps the screens honest without one. */
import { can, type Permission, type Role } from '../roles';
import type { ReportCollection } from './context';
import type { Viewer } from './types';

/** Any one of these permissions is enough to read the collection. */
export const COLLECTION_ACCESS: Record<ReportCollection, readonly Permission[]> = {
  terms: ['offerings.view'],
  offerings: ['offerings.view'],
  presenters: ['offerings.view'],
  hosts: ['offerings.view'],
  venues: ['offerings.view'],
  videos: ['offerings.view'],
  people: ['people.view'],
  registrations: ['registrations.view'],
  enrollments: ['registrations.view', 'rosters.view'],
  payments: ['payments.view'],
  batches: ['payments.view', 'batches.manage'],
  expenses: ['expenses.view'],
  sessions: ['rosters.view'],
  attendance: ['rosters.view'],
  bookings: ['bookings.view'],
  documents: ['records.view'],
  awards: ['awards.view'],
  messages: ['communications.send', 'reports.view'],
  users: ['users.manage', 'users.approve', 'audit.view'],
  audit: ['audit.view'],
};

/**
 * `enforced`: a server gives out records by permission. Without one, a person
 * with reports.finance also gets sums of payments and expenses they may not
 * see one by one, as on the Money tab.
 */
export function viewerOf(roles: readonly Role[], enforced: boolean): Viewer {
  const allowed = (p: Permission) => can(roles, p);
  return {
    can: allowed,
    reads: c => COLLECTION_ACCESS[c].some(allowed)
      || ((c === 'payments' || c === 'expenses') && !enforced && allowed('reports.finance')),
  };
}

export const COLLECTION_NAMES: Record<ReportCollection, string> = {
  terms: 'the terms', offerings: 'the offerings', presenters: 'the presenters', hosts: 'the hosts', venues: 'the venues',
  videos: 'the recordings', people: 'the people', registrations: 'the registrations', enrollments: 'the places in offerings',
  payments: 'the payments', batches: 'the deposit batches', expenses: 'the expenses', sessions: 'the meeting records',
  attendance: 'the attendance records', bookings: 'the bookings', documents: 'the council’s records', awards: 'the award applications',
  messages: 'the messages', users: 'the user accounts', audit: 'the audit trail',
};
