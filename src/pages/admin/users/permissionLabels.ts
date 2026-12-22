/**
 * Plain-language names for each permission in src/core/roles.ts, used in the
 * "What each role can do" table. Typed as Record<Permission, …> so a new
 * permission cannot be added to roles.ts without a description here.
 */
import { PERMISSIONS, type Permission } from '../../../core/roles';

export const PERMISSION_LABELS: Record<Permission, string> = {
  'settings.manage': 'Change the school\'s settings',
  'users.manage': 'Add people who sign in and change their roles',
  'storage.manage': 'Choose where the data is kept',
  'audit.view': 'See the audit trail',
  'terms.edit': 'Set up terms and offering numbers',
  'offerings.view': 'See offerings',
  'offerings.edit': 'Add and change offerings',
  'presenters.edit': 'Add and change presenters',
  'hosts.edit': 'Add and change hosts',
  'venues.edit': 'Add and change venues',
  'people.view': 'See people (students and contacts)',
  'people.viewContact': 'See contact details and private notes',
  'people.viewEmail': 'See email addresses',
  'people.edit': 'Add and change people',
  'people.merge': 'Merge duplicate people',
  'people.import': 'Add people from a CSV file',
  'registrations.view': 'See registrations',
  'registrations.enter': 'Enter paper, phone and door registrations',
  'registrations.edit': 'Change and cancel registrations',
  'payments.view': 'See payments',
  'payments.record': 'Record payments',
  'batches.manage': 'Prepare bank deposits',
  'expenses.view': 'See expenses',
  'expenses.edit': 'Record expenses and presenter pay',
  'rosters.view': 'See class lists',
  'attendance.record': 'Take attendance',
  'catalog.edit': 'Edit the catalog',
  'catalog.details.edit': 'Change offering prices, dates and times, class sizes and numbers (with the Catalog editor role)',
  'catalog.cover.edit': 'Edit the catalog cover',
  'publicity.edit': 'Make posters and announcements',
  'communications.send': 'Send emails and texts',
  'reports.view': 'See reports',
  'reports.finance': 'See financial reports',
  'reports.export': 'Export reports (PDF, Excel)',
  'data.export': 'Make backups and export data',
  'data.import': 'Restore backups, load sample data and bring in Schola 1 records',
};

/** Permissions in the order of the table in roles.ts. */
export const PERMISSION_ORDER: readonly Permission[] = PERMISSIONS;
