/**
 * Roles and permissions.
 *
 * This table is the single source of truth. The browser screens use it to show
 * and hide actions; storage modes with a server (Supabase, MySQL, PostgreSQL)
 * enforce the same table on the server side. The Supabase SQL is generated
 * from this file (scripts/gen-supabase-permissions.mjs), so the two cannot drift.
 *
 * A person may hold several roles; their permissions are the union.
 */

export const ROLES = [
  'admin',
  'registrar',
  'assistant-registrar',
  'treasurer',
  'program-chair',
  'catalog-editor',
  'catalog-details',
  'cover-editor',
  'publicity',
  'reports',
  'presenter',
  'door-volunteer',
  'executive',
] as const;
export type Role = typeof ROLES[number];

export const PERMISSIONS = [
  // administration
  'settings.manage', 'users.manage', 'storage.manage', 'audit.view',
  // programme
  'terms.edit', 'offerings.view', 'offerings.edit', 'presenters.edit', 'hosts.edit', 'venues.edit',
  // people
  'people.view', 'people.viewContact', 'people.viewEmail', 'people.edit', 'people.merge', 'people.import',
  // registration
  'registrations.view', 'registrations.enter', 'registrations.edit',
  // money
  'payments.view', 'payments.record', 'batches.manage', 'expenses.view', 'expenses.edit',
  // meetings
  'rosters.view', 'attendance.record',
  // publishing
  'catalog.edit', 'catalog.details.edit', 'catalog.cover.edit', 'publicity.edit', 'communications.send',
  // reports and data
  'reports.view', 'reports.finance', 'reports.export', 'data.export', 'data.import',
] as const;
export type Permission = typeof PERMISSIONS[number];

export interface RoleInfo {
  label: string;
  description: string;
  permissions: readonly Permission[];
  /**
   * Row-level limit: 'own-offerings' = only offerings where the signed-in user's
   * presenterId is listed, and only their rosters.
   */
  scope?: 'own-offerings';
  /**
   * This role only adds to another one: the Users screen shows it as a
   * tick-box under that role, and it does nothing without it.
   */
  addOnTo?: Role;
}

const ALL: readonly Permission[] = PERMISSIONS;

export const ROLE_INFO: Record<Role, RoleInfo> = {
  admin: {
    label: 'Administrator',
    description: 'Everything, including settings, user accounts, storage mode, backups and the audit trail.',
    permissions: ALL,
  },
  registrar: {
    label: 'Registrar',
    description: 'People (including importing them from a CSV file), registrations (online and paper), confirmations, rosters and attendance.',
    permissions: [
      'offerings.view', 'people.view', 'people.viewContact', 'people.edit', 'people.merge', 'people.import',
      'registrations.view', 'registrations.enter', 'registrations.edit',
      'payments.view', 'payments.record', 'rosters.view', 'attendance.record',
      'communications.send', 'reports.view', 'reports.export', 'data.export',
    ],
  },
  'assistant-registrar': {
    label: 'Assistant registrar',
    description: 'Enters mailed-in paper registrations and the payments enclosed.',
    permissions: [
      'offerings.view', 'people.view', 'people.viewContact', 'people.edit',
      'registrations.view', 'registrations.enter', 'payments.view', 'payments.record',
    ],
  },
  treasurer: {
    label: 'Treasurer',
    description: 'Payments, deposit batches, expenses and presenter pay, and the financial reports.',
    permissions: [
      'offerings.view', 'people.view', 'registrations.view',
      'payments.view', 'payments.record', 'batches.manage', 'expenses.view', 'expenses.edit',
      'reports.view', 'reports.finance', 'reports.export', 'data.export',
    ],
  },
  'program-chair': {
    label: 'Program chair',
    description: 'Terms, offerings, numbering, presenters, hosts, venues and the schedule.',
    permissions: [
      'terms.edit', 'offerings.view', 'offerings.edit', 'presenters.edit', 'hosts.edit', 'venues.edit',
      'registrations.view', 'rosters.view', 'expenses.view', 'reports.view', 'reports.export',
    ],
  },
  'catalog-editor': {
    label: 'Catalog editor',
    description: 'Catalog text, policy pages, offering titles, descriptions and pictures, and the catalog layout.',
    permissions: ['offerings.view', 'catalog.edit', 'presenters.edit'],
  },
  'catalog-details': {
    label: 'Catalog prices and dates',
    description: 'Lets this catalog editor also change prices, dates and times, class sizes and offering numbers.',
    permissions: ['catalog.details.edit'],
    addOnTo: 'catalog-editor',
  },
  'cover-editor': {
    label: 'Catalog cover editor',
    description: 'The catalog cover only (manual editor and cover wizard).',
    permissions: ['offerings.view', 'catalog.cover.edit'],
  },
  publicity: {
    label: 'Publicity',
    description: 'Posters, the weekly email and announcements. Sees people\'s email addresses, but not their other contact details.',
    permissions: ['offerings.view', 'publicity.edit', 'communications.send', 'people.view', 'people.viewEmail'],
  },
  reports: {
    label: 'Reports',
    description: 'All reports, including finance, with charts, PDF and Excel export. Read-only.',
    permissions: [
      'offerings.view', 'people.view', 'registrations.view', 'payments.view', 'expenses.view',
      'rosters.view', 'reports.view', 'reports.finance', 'reports.export',
    ],
  },
  presenter: {
    label: 'Presenter',
    description: 'Their own offerings: rosters, attendance and materials.',
    permissions: ['offerings.view', 'rosters.view', 'attendance.record'],
    scope: 'own-offerings',
  },
  'door-volunteer': {
    label: 'Door volunteer',
    description: 'On the day: attendance, walk-ins and door payments.',
    permissions: ['offerings.view', 'rosters.view', 'attendance.record', 'payments.record'],
  },
  executive: {
    label: 'Executive (read-only)',
    description: 'Views offerings, registrations and reports; changes nothing.',
    permissions: ['offerings.view', 'registrations.view', 'reports.view', 'reports.finance'],
  },
};

/**
 * The parts of an offering that catalog.edit may change without
 * offerings.edit, so that a catalog editor can fix typos in everything the
 * catalog prints about it. The database allows exactly these (the trigger
 * schola_guard_offerings in supabase/migrations; tests/supabase/schema.test.ts
 * checks that the two lists agree).
 */
export const CATALOG_OFFERING_FIELDS = [
  'title', 'subtitle', 'description', 'catalogBlurb', 'imageUrl', 'imageAttachmentId', 'imageCredit', 'catalogOrder', 'featured',
] as const;
export type CatalogOfferingField = typeof CATALOG_OFFERING_FIELDS[number];

/**
 * The further parts of an offering a catalog editor may change when an
 * administrator allows it for that person (the 'catalog-details' add-on:
 * catalog.details.edit together with catalog.edit): prices, dates and times,
 * class size and number. Off by default. The same trigger checks this list.
 *
 * Never part of it: presenter pay, other costs, status, term, kind, category,
 * presenters, venue, host, the registration deadline and custom fields; those
 * need offerings.edit (the program chair).
 */
export const CATALOG_DETAIL_FIELDS = [
  'number', 'schedule', 'capacity', 'feeCents', 'memberFeeCents', 'doorPriceCents',
] as const;
export type CatalogDetailField = typeof CATALOG_DETAIL_FIELDS[number];

/** The roles in table order, without add-ons whose main role is missing. */
export function tidyRoles(roles: readonly Role[]): Role[] {
  return ROLES.filter(r => {
    const main = ROLE_INFO[r].addOnTo;
    return roles.includes(r) && (!main || roles.includes(main));
  });
}

export function permissionsFor(roles: readonly Role[]): Set<Permission> {
  const out = new Set<Permission>();
  for (const r of roles) for (const p of ROLE_INFO[r]?.permissions ?? []) out.add(p);
  return out;
}

export function can(roles: readonly Role[], permission: Permission): boolean {
  return permissionsFor(roles).has(permission);
}

/**
 * May these roles see people's email addresses? people.viewContact includes
 * them; people.viewEmail (publicity) is email addresses only, without phone
 * numbers, addresses or anything else private.
 */
export function canSeeEmail(roles: readonly Role[]): boolean {
  const p = permissionsFor(roles);
  return p.has('people.viewContact') || p.has('people.viewEmail');
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}
