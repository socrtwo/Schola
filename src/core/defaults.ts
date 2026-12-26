import type { OfferingKind, Settings } from './model';
import { SETTINGS_ID } from './model';

export const DEFAULT_OFFERING_KINDS: OfferingKind[] = [
  { key: 'course', label: 'Course (meets several times)', recurring: true },
  { key: 'lecture', label: 'Lecture', recurring: false },
  { key: 'workshop', label: 'Workshop', recurring: false },
  { key: 'performance', label: 'Performance', recurring: false, highlight: true },
  { key: 'trip', label: 'Trip or tour', recurring: false },
];

/** Settings for a school that has not been set up yet (the wizard starts from these). */
export function defaultSettings(now: string = new Date().toISOString()): Settings {
  return {
    id: SETTINGS_ID,
    createdAt: now,
    updatedAt: now,
    version: 1,
    schemaVersion: 2,
    org: { name: '' },
    termSystem: 'semesters-2',
    currentTermId: null,
    offeringKinds: DEFAULT_OFFERING_KINDS.map(k => ({ ...k })),
    categories: ['Arts', 'History', 'Science', 'Technology', 'Wellness', 'Music', 'Finance', 'Travel'],
    customFields: [],
    policies: [],
    registration: {
      deadlineMode: 'none',
      daysBeforeFirstSession: 0,
      allowLateRegistration: true,
      lateFeeCents: 0,
      waitlistEnabled: true,
      walkInsAllowed: true,
      publicFormEnabled: true,
      requireBirthDate: false,
      requireAddress: false,
    },
    membership: { enabled: false, feeCents: 0, label: 'Membership' },
    communications: { weeklyEmailDay: 0, weeklyEmailTime: '17:00', weeklyEmailEnabled: false },
    timezone: typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'America/New_York',
    currency: 'USD',
    weekStartsOn: 0,
    setupMode: null,
    setupCompletedAt: null,
  };
}
