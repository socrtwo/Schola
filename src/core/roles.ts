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
  'information-manager',
  'president',
  'secretary',
  'registrar',
  'assistant-registrar',
  'treasurer',
  'program-chair',
  'curriculum',
  'room-setup',
  'catalog-editor',
  'catalog-details',
  'cover-editor',
  'publicity',
  'awards',
  'reports',
  'reports-private',
  'presenter',
  'door-volunteer',
  'executive',
] as const;
export type Role = typeof ROLES[number];

export const PERMISSIONS = [
  // administration
  'settings.manage', 'users.manage', 'users.approve', 'storage.manage', 'audit.view',
  // programme
  'terms.edit', 'offerings.view', 'offerings.edit', 'offerings.callOff', 'presenters.edit', 'hosts.edit', 'venues.edit',
  'bookings.view', 'bookings.propose', 'bookings.decide', 'rooms.edit',
  // people
  'people.view', 'people.viewContact', 'people.viewEmail', 'people.edit', 'people.merge', 'people.import',
  // registration
  'registrations.view', 'registrations.enter', 'registrations.edit',
  // money
  'payments.view', 'payments.record', 'batches.manage', 'expenses.view', 'expenses.edit', 'finance.setup', 'donors.thank',
  // meetings
  'rosters.view', 'attendance.record',
  // publishing
  'catalog.edit', 'catalog.details.edit', 'catalog.cover.edit', 'publicity.edit', 'posters.approve', 'communications.send', 'site.edit',
  // the council's records and the school's awards
  'records.view', 'records.edit', 'awards.view', 'awards.edit',
  // reports and data
  'reports.view', 'reports.finance', 'reports.export', 'data.export', 'data.import',
] as const;
export type Permission = typeof PERMISSIONS[number];

export interface RoleInfo {
  label: string;
  description: string;
  /** Jobs in a school that this role suits, when its name does not say so. */
  jobs?: readonly string[];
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
  'information-manager': {
    label: 'Information manager',
    description: 'Keeps the system and the website running: website pages, videos, the catalog and its cover, publicity, terms, settings and who may sign in (not administrators). Does not see money, contact details or award applications. Add the Administrator role for someone who also looks after backups and where the data is kept.',
    jobs: ['Information Processing Committee'],
    permissions: [
      'settings.manage', 'users.manage', 'audit.view', 'terms.edit', 'offerings.view', 'hosts.edit', 'venues.edit',
      'bookings.view', 'rooms.edit', 'registrations.view', 'rosters.view', 'attendance.record',
      'catalog.edit', 'catalog.cover.edit', 'publicity.edit', 'site.edit', 'records.view', 'reports.view', 'reports.export',
    ],
  },
  president: {
    label: 'President',
    description: 'Sees how the school is doing, calls off classes for snow or another emergency, thanks donors, approves who may sign in, and reads the council\'s records.',
    jobs: ['Vice President'],
    permissions: [
      'users.approve', 'offerings.view', 'offerings.callOff', 'bookings.view', 'people.view', 'people.viewContact',
      'registrations.view', 'rosters.view', 'payments.view', 'expenses.view', 'donors.thank',
      'records.view', 'reports.view', 'reports.finance', 'reports.export',
    ],
  },
  secretary: {
    label: 'Secretary',
    description: 'Minutes, agendas, notices, bylaws, job descriptions and other records of the council, and the website pages that show them.',
    jobs: ['Assistant secretary'],
    permissions: ['offerings.view', 'records.view', 'records.edit', 'site.edit'],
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
    description: 'Payments, deposit batches, expenses and presenter pay, funds and the budget, and the financial reports.',
    jobs: ['Assistant treasurer'],
    permissions: [
      'offerings.view', 'people.view', 'registrations.view',
      'payments.view', 'payments.record', 'batches.manage', 'expenses.view', 'expenses.edit', 'finance.setup',
      'records.view', 'reports.view', 'reports.finance', 'reports.export', 'data.export',
    ],
  },
  'program-chair': {
    label: 'Program chair',
    description: 'The program of each term: decides on bookings and presenter pay, and looks after terms, offerings, numbering, presenters, hosts, venues, room setups, the schedule and the approval of posters.',
    jobs: ['Dean', 'Assistant dean'],
    permissions: [
      'terms.edit', 'offerings.view', 'offerings.edit', 'offerings.callOff', 'presenters.edit', 'hosts.edit', 'venues.edit',
      'bookings.view', 'bookings.propose', 'bookings.decide', 'rooms.edit', 'posters.approve',
      'registrations.view', 'rosters.view', 'expenses.view', 'records.view', 'reports.view', 'reports.export',
    ],
  },
  curriculum: {
    label: 'Curriculum committee',
    description: 'Finds presenters and enters them in the booking grid. The program chair decides.',
    permissions: ['offerings.view', 'bookings.view', 'bookings.propose'],
  },
  'room-setup': {
    label: 'Room setups',
    description: 'How each room should be arranged, the equipment needed, and what housekeeping has confirmed.',
    permissions: ['offerings.view', 'rooms.edit'],
  },
  'catalog-editor': {
    label: 'Catalog editor',
    description: 'The catalog: its sections and layout, and the titles, descriptions and pictures of the offerings. An administrator can limit an editor to some parts.',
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
    description: 'The front and back cover of the catalog, by hand or with the cover wizard.',
    permissions: ['offerings.view', 'catalog.cover.edit'],
  },
  publicity: {
    label: 'Publicity',
    jobs: ['Photographer'],
    description: 'Posters, mealtime announcements, the weekly email and announcements. Sees people\'s email addresses, but not their other contact details.',
    permissions: ['offerings.view', 'publicity.edit', 'communications.send', 'people.view', 'people.viewEmail'],
  },
  awards: {
    label: 'Awards committee',
    description: 'The school\'s yearly awards: applications, interviews, nominees, amounts and what was paid. These records are private to this role and administrators.',
    permissions: ['offerings.view', 'awards.view', 'awards.edit'],
  },
  reports: {
    label: 'Reports',
    description: 'All reports, including finance and bookings, with charts, PDF and Excel files. Read-only.',
    permissions: [
      'offerings.view', 'bookings.view', 'people.view', 'registrations.view', 'payments.view', 'expenses.view',
      'rosters.view', 'reports.view', 'reports.finance', 'reports.export',
    ],
  },
  'reports-private': {
    label: 'Private details in reports',
    description: 'Lets this person also see phone numbers, email and home addresses, birth dates, emergency contacts and accessibility needs, in reports and in the list of people.',
    permissions: ['people.viewContact'],
    addOnTo: 'reports',
  },
  presenter: {
    label: 'Presenter',
    description: 'Their own offerings: rosters, attendance and materials.',
    permissions: ['offerings.view', 'rosters.view', 'attendance.record'],
    scope: 'own-offerings',
  },
  'door-volunteer': {
    label: 'Door volunteer',
    jobs: ['Attendance committee', 'Greeter'],
    description: 'On the day: attendance, walk-ins and door payments.',
    permissions: ['offerings.view', 'rosters.view', 'attendance.record', 'payments.record'],
  },
  executive: {
    label: 'Executive (read-only)',
    description: 'Views offerings, bookings, registrations, the council\'s records and reports; changes nothing.',
    jobs: ['Council member'],
    permissions: ['offerings.view', 'bookings.view', 'registrations.view', 'records.view', 'reports.view', 'reports.finance'],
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
  'title', 'subtitle', 'description', 'catalogBlurb', 'imageUrl', 'imageAttachmentId', 'imageCredit', 'catalogOrder', 'featured', 'topics',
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
  'number', 'schedule', 'capacity', 'minimum', 'feeCents', 'memberFeeCents', 'doorPriceCents',
] as const;
export type CatalogDetailField = typeof CATALOG_DETAIL_FIELDS[number];

/**
 * What a person must be allowed to see for a backup, or a move to another
 * storage mode, to hold everything. A server that enforces permissions simply
 * leaves out what they may not see, and restoring such a file would erase it.
 */
export const BACKUP_PERMISSIONS: readonly Permission[] = [
  'data.export', 'users.manage', 'audit.view', 'offerings.view', 'bookings.view', 'people.viewContact',
  'registrations.view', 'payments.view', 'expenses.view', 'rosters.view', 'communications.send', 'records.view', 'awards.view',
];

export function canBackUpEverything(roles: readonly Role[]): boolean {
  const p = permissionsFor(roles);
  return BACKUP_PERMISSIONS.every(x => p.has(x));
}

/**
 * Someone who manages accounts without being an administrator (the
 * information manager) must not be able to become one: they cannot touch an
 * administrator's account, hand out that role, or change their own roles.
 * Checked by the screens, the lock on this device, the database
 * (schola_guard_app_users) and the admin-users function. `next` = the roles
 * to give; null for another change of the account. Returns why not, or null.
 */
export function accountChangeProblem(
  me: { userId: string; roles: readonly Role[] } | null, target: { id: string; roles: readonly Role[] } | null, next: readonly Role[] | null,
): string | null {
  if (!me || me.roles.includes('admin')) return null;
  if (target?.roles.includes('admin')) return 'Only an administrator can change an administrator’s account.';
  if (next?.includes('admin')) return 'Only an administrator can make someone an administrator.';
  if (next && target && target.id === me.userId) return 'You cannot change your own roles. Ask an administrator.';
  return null;
}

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
