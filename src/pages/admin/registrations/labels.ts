import type { Enrollment, Registration, RegistrationSource } from '../../../core/model';

export const SOURCE_LABEL: Record<RegistrationSource, string> = {
  online: 'Online', paper: 'Paper form', phone: 'Phone', door: 'At the door', staff: 'Staff entry', import: 'Imported',
};

export const STATUS_LABEL: Record<Registration['status'], string> = {
  submitted: 'Submitted', confirmed: 'Confirmed', cancelled: 'Cancelled',
};

export const STATUS_TONE: Record<Registration['status'], string> = {
  submitted: 'bg-amber-100 text-amber-950 border border-amber-400',
  confirmed: 'bg-green-100 text-green-950 border border-green-500',
  cancelled: 'bg-gray-200 text-gray-900 border border-gray-500',
};

export function enrollmentStatus(e: Pick<Enrollment, 'status' | 'waitlistPosition'>): string {
  if (e.status === 'enrolled') return 'Enrolled';
  if (e.status === 'waitlisted') return e.waitlistPosition ? `Waitlist number ${e.waitlistPosition}` : 'On the waitlist';
  return 'Cancelled';
}

/** "2 enrolled · 1 waitlisted" */
export function placesSummary(enrollments: readonly Enrollment[]): string {
  const n = (s: Enrollment['status']) => enrollments.filter(e => e.status === s).length;
  const parts = [n('enrolled') && `${n('enrolled')} enrolled`, n('waitlisted') && `${n('waitlisted')} waitlisted`, n('cancelled') && `${n('cancelled')} cancelled`];
  return parts.filter(Boolean).join(' · ') || 'No places';
}

/** "Dec 20, 2026, 5:05 PM" in the device's time zone. */
export function formatMoment(ts: string | null | undefined): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}
