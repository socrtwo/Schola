import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StorageError } from '../../src/core/errors';
import type { NewRecord, Payment, Registration } from '../../src/core/model';
import type { DataStore } from '../../src/core/store';
import Dashboard from '../../src/pages/admin/Dashboard';
import { person } from '../helpers/factories';
import { renderAs } from './render';
import { enrollment, seedProgram, type ProgramSeed } from './seed';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 8, 9, 12, 0)); // Wednesday, Sep 9, 2026
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const registration = (personId: string, termId: string, status: Registration['status'] = 'confirmed'): NewRecord<Registration> => ({
  personId, termId, source: 'paper', status, confirmationCode: 'ABC-234', submittedAt: '2026-08-20T15:00:00.000Z',
  enteredByUserId: null, totalCents: 8500, confirmation: { emailedAt: null, textedAt: null, mailedAt: null, printedAt: null }, custom: {},
});
const payment = (over: Partial<NewRecord<Payment>>): NewRecord<Payment> => ({
  personId: null, registrationId: null, offeringId: null, termId: null, kind: 'registration', method: 'check',
  amountCents: 8500, receivedOn: '2026-08-21', batchId: null, recordedByUserId: null, ...over,
});

async function busySchool(s: DataStore): Promise<ProgramSeed> {
  const seed = await seedProgram(s);
  const [pat, chris, jo] = seed.people;
  await s.collection('enrollments').insert(enrollment(seed.painting.id, jo.id));
  const extra = await s.collection('people').insert(person({ firstName: 'Pat', lastName: 'Sample', email: 'pat.other@example.org', phone: '555-0177' }));
  await s.collection('enrollments').insert(enrollment(seed.painting.id, extra.id, { status: 'waitlisted', waitlistPosition: 1 }));
  await s.collection('registrations').insert(registration(pat.id, seed.fall.id));
  await s.collection('registrations').insert(registration(chris.id, seed.fall.id));
  await s.collection('registrations').insert(registration(jo.id, seed.fall.id, 'cancelled'));
  await s.collection('registrations').insert(registration(jo.id, seed.spring.id));
  await s.collection('payments').insert(payment({ termId: seed.fall.id }));
  await s.collection('payments').insert(payment({ termId: seed.fall.id, method: 'cash', amountCents: 1500 }));
  await s.collection('payments').insert(payment({ termId: seed.fall.id, kind: 'refund', method: 'check', amountCents: -1000 }));
  await s.collection('payments').insert(payment({ termId: seed.spring.id, amountCents: 99900, batchId: 'batch-1' }));
  return seed;
}

const tile = (label: string) => screen.getByText(label, { selector: 'p' }).closest('[role="group"]') as HTMLElement;

describe('Dashboard', () => {
  it('shows the current term\'s figures to an administrator', async () => {
    await renderAs<ProgramSeed>(<Dashboard />, { seed: busySchool });
    await screen.findByText('Current term: Fall 2026.');
    expect(within(tile('Offerings in Fall 2026')).getByText('2')).toBeTruthy();
    expect(await within(tile('Registrations')).findByText('2')).toBeTruthy();
    expect(await within(tile('Seats filled')).findByText('3 of 3')).toBeTruthy();
    expect(await within(tile('Seats filled')).findByText('Plus 1 in offerings with no limit.')).toBeTruthy();
    expect(await within(tile('Full offerings')).findByText('1')).toBeTruthy();
    expect(await within(tile('Full offerings')).findByText('1 offering has a waiting list (1 person).')).toBeTruthy();
    expect(await within(tile('Money received')).findByText('$90.00')).toBeTruthy();
    const week = screen.getByRole('heading', { name: 'This week’s meetings' }).closest('section') as HTMLElement;
    expect(within(week).getByText('2')).toBeTruthy();
    expect(within(week).getByText('Tue Sep 8, 10:00 AM: 150 “Painting for Beginners”')).toBeTruthy();
    expect(within(week).getByRole('link', { name: /Open the schedule/ }).getAttribute('href')).toBe('/admin/schedule?date=2026-09-09');
    const attention = screen.getByRole('heading', { name: /Things needing attention/ }).closest('section') as HTMLElement;
    expect(await within(attention).findByText('1 check is not yet in a deposit')).toBeTruthy();
    expect(within(attention).getByRole('link', { name: /Prepare a deposit/ }).getAttribute('href')).toBe('/admin/batches');
    expect(await within(attention).findByText('2 people may be entered twice')).toBeTruthy();
    expect(within(attention).getByRole('link', { name: /Review on People/ }).getAttribute('href')).toBe('/admin/people');
  });

  it('hides money and people figures from roles without those permissions', async () => {
    await renderAs<ProgramSeed>(<Dashboard />, { seed: busySchool, roles: ['executive'] });
    await screen.findByText('Current term: Fall 2026.');
    expect(tile('Registrations')).toBeTruthy();
    expect(screen.queryByText('Money received')).toBeNull();
    expect(screen.queryByText(/Things needing attention/)).toBeNull();
  });

  it('shows a presenter only their own offerings and meetings', async () => {
    await renderAs<ProgramSeed>(<Dashboard />, { seed: busySchool, roles: ['presenter'], user: s => ({ presenterId: s.lee.id }) });
    await screen.findByText('Current term: Fall 2026.');
    expect(within(tile('Offerings in Fall 2026')).getByText('1')).toBeTruthy();
    expect(screen.queryByText('Registrations', { selector: 'p' })).toBeNull();
    const week = screen.getByRole('heading', { name: 'This week’s meetings' }).closest('section') as HTMLElement;
    expect(within(week).getByText(/Birds of the Valley/)).toBeTruthy();
    expect(within(week).queryByText(/Painting/)).toBeNull();
  });

  it('shows a getting-started checklist when there is no data', async () => {
    await renderAs(<Dashboard />, {});
    expect(await screen.findByRole('heading', { name: 'Getting started' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Terms & numbering' }).getAttribute('href')).toBe('/admin/terms');
    expect(screen.getByRole('link', { name: 'Open Offerings' }).getAttribute('href')).toBe('/admin/offerings');
    expect(screen.queryByRole('link', { name: 'Open the setup' })).toBeNull(); // setup already done
  });

  it('copes with no settings at all and points to the setup', async () => {
    await renderAs(<Dashboard />, { withSettings: false });
    expect(await screen.findByRole('heading', { name: 'Getting started' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the setup' }).getAttribute('href')).toBe('/setup');
  });

  it('says plainly when a figure could not be loaded', async () => {
    await renderAs<ProgramSeed>(<Dashboard />, {
      seed: async s => {
        const seed = await busySchool(s);
        vi.spyOn(s.collection('registrations'), 'list').mockRejectedValue(new StorageError('unavailable', 'blocked'));
        return seed;
      },
    });
    expect(await screen.findByText(/Could not be loaded: This device is not letting Schola store data/)).toBeTruthy();
    expect(await within(tile('Money received')).findByText('$90.00')).toBeTruthy();
  });
});
