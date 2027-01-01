/**
 * The people export (data.export). Contact details, birth dates, accessibility
 * needs, notes and sensitive custom fields are included only for viewers with
 * people.viewContact, the same as online (the people_visible view); viewers
 * with people.viewEmail get the email column and nothing else of these. Merged
 * records are left out. The column names are ones the importer reads back.
 */
import type { CustomFieldDef, CustomValue, Person } from '../../../core/model';
import { MEMBER_STATUS_LABELS, byName } from './shared';

type Cell = string | number | boolean | null | undefined;

function customText(v: CustomValue | undefined): Cell {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return v;
}

export function peopleExportRows(
  people: readonly Person[], customFields: readonly CustomFieldDef[], withContact: boolean, withEmail = withContact,
): Cell[][] {
  const fields = customFields
    .filter(f => f.entity === 'person' && (withContact || !f.sensitive))
    .sort((a, b) => a.order - b.order);
  const header: Cell[] = [
    'First Name', 'Last Name', 'Student ID',
    ...(withContact ? ['Email', 'Phone', 'Cell Phone', 'Building', 'Unit', 'Street', 'City', 'State', 'ZIP', 'Emergency Contact', 'Emergency Contact Phone']
      : withEmail ? ['Email'] : []),
    ...(withContact ? ['Birth Date'] : []), 'Member Status', 'Member Since', ...(withContact ? ['Accessibility Needs'] : []),
    'Contact by Email', 'Weekly Email', 'Contact by Text', 'Contact by Mail', 'How Heard', ...(withContact ? ['Notes'] : []),
    ...fields.map(f => f.label),
  ];
  const yes = (b: boolean) => (b ? 'Yes' : 'No');
  const rows = [...people].filter(p => !p.mergedIntoId).sort(byName).map(p => [
    p.firstName, p.lastName, p.studentNumber,
    ...(withContact ? [p.email, p.phone, p.cellPhone, p.building, p.unit, p.street, p.city, p.state, p.zip, p.emergencyContactName, p.emergencyContactPhone]
      : withEmail ? [p.email] : []),
    ...(withContact ? [p.birthDate ?? ''] : []), MEMBER_STATUS_LABELS[p.memberStatus] ?? p.memberStatus, p.memberSince ?? '',
    ...(withContact ? [p.accessibilityNeeds] : []),
    yes(p.contactPrefs?.email), yes(p.contactPrefs?.email && p.contactPrefs.weekly !== false), yes(p.contactPrefs?.sms), yes(p.contactPrefs?.mail), p.howHeard, ...(withContact ? [p.notes] : []),
    ...fields.map(f => customText(p.custom?.[f.key])),
  ]);
  return [header, ...rows];
}
