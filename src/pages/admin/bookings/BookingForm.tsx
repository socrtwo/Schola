/** Enter or change a booking: a presenter and a date for a coming term. */
import { followUps, usesOfDate } from '../../../core/bookings';
import type { Booking, Host, NewRecord, Offering, OfferingKind, Presenter, Term, Venue } from '../../../core/model';
import { centsToDecimal, parseMoney } from '../../../core/money';
import { useAuth } from '../../../core/react';
import { can } from '../../../core/roles';
import { formatTime } from '../../../core/schedule';
import { isISODate, isValidEmail } from '../../../core/text';
import { MoneyField, Notice, SelectField, TextAreaField, TextField } from '../../../ui';
import { FormShell } from '../../shared/forms/FormShell';
import { useRecordForm } from '../../shared/forms/useRecordForm';
import { sortTerms } from '../reports/shared';

interface Draft {
  termId: string; title: string; kind: string; category: string; date: string; start: string; end: string; venueId: string; hostId: string;
  presenterId: string; presenterName: string; presenterEmail: string; presenterPhone: string; honorarium: string;
  abstract: string; bio: string; notes: string;
}

export function BookingForm({ booking, termId, terms, venues, hosts, presenters, kinds, categories, bookings, offerings, onClose }: {
  booking: Booking | null; termId: string | null; terms: readonly Term[]; venues: readonly Venue[]; hosts: readonly Host[];
  presenters: readonly Presenter[]; kinds: readonly OfferingKind[]; categories: readonly string[];
  bookings: readonly Booking[]; offerings: readonly Offering[]; onClose: () => void;
}) {
  const { user } = useAuth();
  const mayDecide = !!user && can(user.roles, 'bookings.decide');
  const f = useRecordForm<'bookings', Draft>({
    collection: 'bookings', noun: 'booking', record: booking, nameOf: b => `“${b.title}”`, onClose,
    draft: b => ({
      termId: b ? b.termId ?? '' : termId ?? '', title: b?.title ?? '', kind: b?.kind ?? kinds.find(k => k.key === 'lecture')?.key ?? kinds[0]?.key ?? '',
      category: b?.category ?? '', date: b?.date ?? '', start: b?.start ?? '', end: b?.end ?? '', venueId: b?.venueId ?? '', hostId: b?.hostId ?? '',
      presenterId: b?.presenterId ?? '', presenterName: b?.presenterName ?? '', presenterEmail: b?.presenterEmail ?? '', presenterPhone: b?.presenterPhone ?? '',
      honorarium: b?.honorariumCents ? centsToDecimal(b.honorariumCents) : '', abstract: b?.abstract ?? '', bio: b?.bio ?? '', notes: b?.notes ?? '',
    }),
    check: d => {
      const pay = d.honorarium.trim() ? parseMoney(d.honorarium) : 0;
      return {
        presenterName: d.presenterName.trim() ? undefined : 'Enter the presenter’s name.',
        title: d.title.trim() ? undefined : 'Enter a title. A working title is fine.',
        date: d.date && !isISODate(d.date) ? 'Enter a real date, or leave it blank.' : undefined,
        end: d.start && d.end && d.end <= d.start ? 'The end must be later than the start.' : undefined,
        presenterEmail: d.presenterEmail.trim() && !isValidEmail(d.presenterEmail) ? 'That email address does not look right. It should look like name@example.org.' : undefined,
        honorarium: pay === null || pay < 0 ? 'Enter an amount like 100.00, or leave it blank for nothing.' : undefined,
      };
    },
    build: (d, base) => {
      const record = {
        termId: d.termId || null, title: d.title.trim(), kind: d.kind, category: d.category, date: d.date || null, start: d.start || null, end: d.end || null,
        venueId: d.venueId || null, hostId: d.hostId || null, presenterId: d.presenterId || null, presenterName: d.presenterName.trim(),
        presenterEmail: d.presenterEmail.trim() || undefined, presenterPhone: d.presenterPhone.trim() || undefined,
        honorariumCents: (d.honorarium.trim() && parseMoney(d.honorarium)) || 0,
        abstract: d.abstract.trim(), bio: d.bio.trim(), notes: d.notes.trim() || undefined,
      };
      if (base) return { ...record, ...followUps(base, record, mayDecide) };
      return {
        ...record, status: 'proposed', honorariumAuthorizedOn: null, decidedOn: null, offeringId: null,
        bookedByUserId: user?.userId ?? null, bookedByName: user?.displayName || user?.email || 'Staff',
      } as NewRecord<Booking>;
    },
  });
  const { d, set, text, errors } = f;
  const onDay = isISODate(d.date) ? usesOfDate(d.date, bookings, offerings, booking?.id) : [];

  const choosePresenter = (id: string) => {
    set('presenterId', id);
    const p = presenters.find(x => x.id === id);
    if (!p) return;
    set('presenterName', p.name);
    if (p.email && !d.presenterEmail) set('presenterEmail', p.email);
    if (p.phone && !d.presenterPhone) set('presenterPhone', p.phone);
    if (p.bio && !d.bio) set('bio', p.bio);
    if (p.defaultFeeCents && !d.honorarium) set('honorarium', centsToDecimal(p.defaultFeeCents));
  };

  return (
    <FormShell {...f.shell}>
      <SelectField label="Is this presenter already in the list?" optional value={d.presenterId} onChange={e => choosePresenter(e.target.value)}
        help="Choosing one fills in what Schola already knows.">
        <option value="">No, or not sure</option>
        {[...presenters].filter(p => p.active || p.id === d.presenterId).sort((a, b) => a.name.localeCompare(b.name)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </SelectField>
      <TextField label="Presenter’s name" value={d.presenterName} onChange={text('presenterName')} error={errors.presenterName} autoComplete="off" data-autofocus />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <TextField label="Presenter’s email" optional type="email" value={d.presenterEmail} onChange={text('presenterEmail')} error={errors.presenterEmail} autoComplete="off" />
        <TextField label="Presenter’s phone" optional type="tel" value={d.presenterPhone} onChange={text('presenterPhone')} autoComplete="off" />
      </div>
      <TextField label="Title" value={d.title} onChange={text('title')} error={errors.title} autoComplete="off" />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <SelectField label="Term" value={d.termId} onChange={text('termId')}>
          <option value="">No term</option>
          {sortTerms(terms).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </SelectField>
        <SelectField label="Kind" value={d.kind} onChange={text('kind')}>
          {kinds.map(k => <option key={k.key} value={k.key}>{k.label}</option>)}
        </SelectField>
        <SelectField label="Subject" optional value={d.category} onChange={text('category')}>
          <option value="">Not decided</option>
          {categories.map(c => <option key={c} value={c}>{c}</option>)}
        </SelectField>
        <TextField label="Date" optional type="date" value={d.date} onChange={text('date')} error={errors.date} />
        <TextField label="Starts" optional type="time" value={d.start} onChange={text('start')} />
        <TextField label="Ends" optional type="time" value={d.end} onChange={text('end')} error={errors.end} />
      </div>
      {onDay.length > 0 && (
        <Notice tone="warning" title="Already on that day">
          <ul className="list-disc pl-6">
            {onDay.map(u => <li key={u.id}>{u.start ? `${formatTime(u.start)}: ` : ''}{u.label} ({u.status.toLowerCase()})</li>)}
          </ul>
        </Notice>
      )}
      {booking?.status === 'tentative' && !mayDecide && (
        <Notice>If you change the date, time or room, the program chair has to reserve it again.</Notice>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SelectField label="Room" optional value={d.venueId} onChange={text('venueId')}>
          <option value="">Not decided</option>
          {venues.filter(v => v.active || v.id === d.venueId).map(v => <option key={v.id} value={v.id}>{[v.name, v.room].filter(Boolean).join(', ')}</option>)}
        </SelectField>
        <SelectField label="Host" optional value={d.hostId} onChange={text('hostId')} help="Who introduces the presenter.">
          <option value="">Not decided</option>
          {hosts.filter(h => h.active || h.id === d.hostId).map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
        </SelectField>
      </div>
      <MoneyField label="Presenter’s pay" optional value={d.honorarium} onChange={text('honorarium')} error={errors.honorarium}
        help={booking?.honorariumAuthorizedOn ? 'Authorized. If you change the amount, it must be authorized again.' : 'Leave blank for nothing. The program chair authorizes it.'} />
      <TextAreaField label="Description for the catalog" optional rows={5} value={d.abstract} onChange={text('abstract')} />
      <TextAreaField label="About the presenter" optional rows={4} value={d.bio} onChange={text('bio')} />
      <TextAreaField label="Notes" optional rows={3} value={d.notes} onChange={text('notes')} help="Equipment, directions, dinner with the presenter and so on. Staff only." />
    </FormShell>
  );
}
