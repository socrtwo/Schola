/** Plain words for the kinds and statuses kept as short codes, as reports print them. */
import type {
  AuditEntry, AwardStatus, BookingStatus, DocumentKind, ExpenseKind, MemberStatus, Message, OfferingStatus, PaymentKind, PaymentMethod,
  Registration, RegistrationSource, Schedule, Term,
} from '../model';

type Words<K extends string> = Readonly<Record<K, string>>;

export const SOURCE_WORDS: Words<RegistrationSource> = {
  online: 'Online', paper: 'Paper form', phone: 'Phone', door: 'At the door', staff: 'Entered by staff', import: 'Imported',
};
export const METHOD_WORDS: Words<PaymentMethod> = {
  check: 'Check', cash: 'Cash', card: 'Card', paypal: 'PayPal', stripe: 'Stripe', bank: 'Bank transfer', other: 'Other',
};
export const KIND_WORDS: Words<PaymentKind> = {
  registration: 'Registration fees', door: 'At the door', donation: 'Donations', membership: 'Memberships',
  materials: 'Materials', 'late-fee': 'Late fees', refund: 'Refunds', other: 'Other',
};
export const EXPENSE_WORDS: Words<ExpenseKind> = {
  'presenter-fee': 'Presenter fees', venue: 'Room or venue', materials: 'Materials', printing: 'Printing',
  postage: 'Postage', advertising: 'Advertising', other: 'Other',
};
export const OFFERING_STATUS_WORDS: Words<OfferingStatus> = {
  draft: 'Draft', published: 'Published', cancelled: 'Cancelled', archived: 'Archived',
};
export const PLACE_WORDS = { enrolled: 'Enrolled', waitlisted: 'Waitlisted', cancelled: 'Cancelled' } as const;
export const REGISTRATION_WORDS: Words<Registration['status']> = { submitted: 'Submitted', confirmed: 'Confirmed', cancelled: 'Cancelled' };
export const MEMBER_WORDS: Words<MemberStatus> = {
  member: 'Member', 'non-member': 'Not a member', honorary: 'Honorary member', prospect: 'Prospective member',
};
export const TERM_STATUS_WORDS: Words<Term['status']> = { planning: 'Being planned', open: 'Open', closed: 'Finished', archived: 'Archived' };
export const SCHEDULE_WORDS: Words<Schedule['kind'] | 'none'> = {
  single: 'Once', weekly: 'Weekly', monthly: 'Monthly', dates: 'On certain dates', tba: 'To be announced', none: 'No meetings',
};
export const DOCUMENT_WORDS: Words<DocumentKind> = {
  minutes: 'Minutes', agenda: 'Agenda', notice: 'Notice', decision: 'Decision', bylaws: 'Bylaws', 'job-description': 'Job description',
  report: 'Report', correspondence: 'Correspondence', catalog: 'Past catalog', other: 'Other',
};
export const AWARD_WORDS: Words<AwardStatus> = {
  applied: 'Applied', interviewed: 'Interviewed', nominated: 'Nominated', approved: 'Approved by the council', declined: 'Not chosen',
};
export const BOOKING_WORDS: Words<BookingStatus> = {
  proposed: 'Proposed', tentative: 'Tentative', accepted: 'Accepted', declined: 'Declined', withdrawn: 'Withdrawn',
};
export const CHANNEL_WORDS: Words<Message['channel']> = { email: 'Email', sms: 'Text message', mail: 'Letter', print: 'Printed' };
export const PURPOSE_WORDS: Words<Message['purpose']> = {
  weekly: 'Weekly email', confirmation: 'Registration confirmation', cancellation: 'Cancellation notice', reminder: 'Reminder', custom: 'Message',
};
export const MESSAGE_STATUS_WORDS: Words<Message['status']> = {
  scheduled: 'Waiting', sent: 'Sent', 'handed-off': 'Sent from the person’s own email program', failed: 'Failed',
};
export const ACTION_WORDS: Words<AuditEntry['action']> = {
  create: 'Added', update: 'Changed', delete: 'Deleted', import: 'Imported', export: 'Exported', restore: 'Restored a backup',
  'switch-storage': 'Moved the data', 'sign-in': 'Signed in', 'sign-out': 'Signed out', settings: 'Settings or sign-in',
};
