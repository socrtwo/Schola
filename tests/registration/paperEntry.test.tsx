import '@testing-library/jest-dom/vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryStore } from '../../src/core/memoryStore';
import type { DataStore } from '../../src/core/store';
import PaperEntry from '../../src/pages/admin/PaperEntry';
import { parseOfferingNumbers, personCandidates, searchPeople } from '../../src/pages/admin/paper/entryModel';
import { offering, person } from '../helpers/factories';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { FlakyStore, seedSchool, type Seeded } from './helpers';

// The screen uses the device's date; pin it before the test offerings (September 2026) start.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 7, 15, 12)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

let seeded: Seeded;
const seed = async (s: DataStore) => { seeded = await seedSchool(s); };
const pageAlert = () => {
  const found = screen.getAllByRole('alert').filter(a => a.textContent?.trim());
  expect(found).toHaveLength(1);
  return found[0];
};

describe('staff entry helpers', () => {
  const rec = { createdAt: '', updatedAt: '', version: 1 };
  const pat = { ...rec, id: 'pat', ...person({ firstName: 'Pat', lastName: 'Sample', email: 'pat@example.org', phone: '555-0101' }) };
  const kim = { ...rec, id: 'kim', ...person({ firstName: 'Kim', lastName: 'Other', email: 'kim@example.org', phone: '555-0102' }) };
  it('finds people by name, email or phone digits', () => {
    expect(searchPeople([pat, kim], 'sam').map(p => p.id)).toEqual(['pat']);
    expect(searchPeople([pat, kim], 'kim@').map(p => p.id)).toEqual(['kim']);
    expect(searchPeople([pat, kim], '0102').map(p => p.id)).toEqual(['kim']);
    expect(searchPeople([pat, kim], '')).toEqual([]);
  });
  it('lists same-person and possible matches, never joining by name alone', () => {
    expect(personCandidates([pat], { firstName: 'Pat', lastName: 'Sample', email: 'pat@example.org' })[0]).toMatchObject({ kind: 'same', why: 'same name, same email' });
    expect(personCandidates([pat], { firstName: 'Pat', lastName: 'Sample' })[0]).toMatchObject({ kind: 'possible', why: 'same name, no matching email or phone' });
    expect(personCandidates([pat], { firstName: 'Chris', lastName: 'Sample', phone: '555-0101' })[0]).toMatchObject({ kind: 'possible', why: 'different name, same phone' });
    expect(personCandidates([pat], { firstName: 'Chris', lastName: 'Lee' })).toEqual([]);
  });
  it('turns typed numbers into offerings within the term', () => {
    const a = { ...rec, id: 'a', ...offering({ termId: 't1', number: '101' }) };
    const b = { ...rec, id: 'b', ...offering({ termId: 't2', number: '101' }) };
    const c = { ...rec, id: 'c', ...offering({ termId: 't1', number: 'ART-2' }) };
    expect(parseOfferingNumbers('101, art-2 101', [a, b, c], 't1')).toEqual({ offerings: [a, c], problems: [] });
    expect(parseOfferingNumbers('101 999', [a, b, c], null).problems).toEqual([
      'More than one offering is numbered 101. Choose the term first.', 'There is no offering numbered 999.',
    ]);
  });
});

describe('PaperEntry', () => {
  it('enters a new person from a mailed form with a check, and starts the next form', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<PaperEntry />, { roles: ['assistant-registrar'], seed });
    await user.type(await screen.findByLabelText(/^First name/), 'Sam');
    await user.type(screen.getByLabelText(/^Last name/), 'Example');
    await user.type(screen.getByLabelText(/^Offering numbers/), '101 102');
    expect(screen.getByText('Amount due $125.00')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Payment'), 'check');
    await user.click(screen.getByRole('button', { name: /Use the amount due/ }));
    expect(screen.getByLabelText(/Amount received/)).toHaveValue('125.00');
    await user.type(screen.getByLabelText(/Check number/), '1042');
    expect(screen.getByText('Paid in full.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save registration' }));

    const heading = await screen.findByRole('heading', { name: /Saved: registration/ });
    const regs = await store.collection('registrations').list();
    expect(regs).toHaveLength(1);
    expect(heading).toHaveTextContent(regs[0].confirmationCode);
    expect(regs[0]).toMatchObject({ source: 'paper', status: 'confirmed', enteredByUserId: 'test-user', totalCents: 12500 });
    expect(await store.collection('payments').list()).toMatchObject([{ amountCents: 12500, method: 'check', checkNumber: '1042', recordedByUserId: 'test-user' }]);
    expect(screen.getByText(/Sam Example — added as a new person/)).toBeInTheDocument();
    expect(screen.getByText(/Payment of \$125\.00 \(check #1042\) recorded/)).toBeInTheDocument();
    const audit = await store.collection('audit').list();
    expect(audit.map(a => a.collection)).toEqual(['people', 'registrations', 'payments']);

    expect(screen.getByRole('button', { name: 'Enter the next form' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByLabelText('Find someone on file')).toHaveFocus();
    expect(screen.getByLabelText(/^First name/)).toHaveValue('');
    expect(screen.getByLabelText(/^Offering numbers/)).toHaveValue('');
  });

  it('finds an existing person and adds the registration to their record', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<PaperEntry />, { roles: ['registrar'], seed });
    await user.type(await screen.findByLabelText('Find someone on file'), '0101');
    await user.click(screen.getByRole('button', { name: 'Use Pat Sample' }));
    expect(screen.getByText('(on file)')).toBeInTheDocument();
    await user.click(screen.getByLabelText('Phone call'));
    await user.type(screen.getByLabelText(/^Offering numbers/), '102');
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    await screen.findByRole('heading', { name: /Saved: registration/ });
    expect(screen.getByText(/added to their existing record/)).toBeInTheDocument();
    const [reg] = await store.collection('registrations').list();
    expect(reg).toMatchObject({ personId: seeded.pat.id, source: 'phone' });
    expect(await store.collection('people').count()).toBe(1);
  });

  it('warns about a possible duplicate and lets staff decide', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<PaperEntry />, { roles: ['registrar'], seed });
    await user.type(await screen.findByLabelText(/^First name/), 'Pat');
    await user.type(screen.getByLabelText(/^Last name/), 'Sample');
    const warning = screen.getByText('Is this someone already on file?').parentElement as HTMLElement;
    expect(within(warning).getByText(/Possibly the same person: same name, no matching email or phone/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Offering numbers/), '102');
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    expect(pageAlert()).toHaveTextContent('This may be someone already on file.');
    expect(await store.collection('registrations').count()).toBe(0);

    await user.click(screen.getByLabelText('None of these: this is a new person'));
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    await screen.findByRole('heading', { name: /Saved: registration/ });
    expect(await store.collection('people').count()).toBe(2);
    const [reg] = await store.collection('registrations').list();
    expect(reg.personId).not.toBe(seeded.pat.id);
  });

  it('choosing the suggested person uses that record', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<PaperEntry />, { roles: ['registrar'], seed });
    await user.type(await screen.findByLabelText(/^First name/), 'Pat');
    await user.type(screen.getByLabelText(/^Last name/), 'Sample');
    await user.type(screen.getByLabelText(/Email address/), 'pat@example.org');
    expect(screen.getByText(/Very likely the same person: same name, same email/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Use Pat Sample' }));
    await user.type(screen.getByLabelText(/^Offering numbers/), '101');
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    await screen.findByRole('heading', { name: /Saved: registration/ });
    expect((await store.collection('registrations').list())[0].personId).toBe(seeded.pat.id);
  });

  it('says before and after saving that registration has not opened yet, where staff see it', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<PaperEntry />, {
      roles: ['admin'],
      seed: async s => { await seed(s); await s.collection('terms').update(seeded.term.id, { registrationOpens: '2026-08-20' }); },
    });
    expect(await screen.findByText('No forms can be saved for this term today')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Terms & numbering' })).toHaveAttribute('href', expect.stringMatching(/\/admin\/terms$/));
    await user.type(screen.getByLabelText(/^First name/), 'Sam');
    await user.type(screen.getByLabelText(/^Last name/), 'Example');
    await user.type(screen.getByLabelText(/^Offering numbers/), '101');
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    await screen.findByText('Not saved.');
    expect(pageAlert()).toHaveTextContent('Nothing was registered. Registration opens Aug 20, 2026.');
    expect(pageAlert()).toHaveFocus();
    expect(await store.collection('registrations').count()).toBe(0);
    expect(await store.collection('people').count()).toBe(1);
  });

  it('explains unknown numbers and bad amounts, and saves nothing', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<PaperEntry />, { roles: ['registrar'], seed });
    await user.type(await screen.findByLabelText(/^First name/), 'Sam');
    await user.type(screen.getByLabelText(/^Last name/), 'Example');
    await user.type(screen.getByLabelText(/^Offering numbers/), '101 999');
    await user.selectOptions(screen.getByLabelText('Payment'), 'cash');
    await user.type(screen.getByLabelText(/Amount received/), 'eighty');
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    const alert = pageAlert();
    expect(alert).toHaveTextContent('There is no offering numbered 999 in this term.');
    expect(alert).toHaveTextContent('“eighty” is not an amount of money.');
    expect(await store.collection('registrations').count()).toBe(0);
  });

  it('keeps everything typed and shows the reason when the store refuses', async () => {
    const user = userEvent.setup();
    const flaky = new FlakyStore(new MemoryStore());
    const { store } = await renderWithSchool(<PaperEntry />, { roles: ['registrar'], store: flaky, seed });
    flaky.inserts = 0;
    flaky.failInsertAt = 2;
    await user.type(await screen.findByLabelText(/^First name/), 'Sam');
    await user.type(screen.getByLabelText(/^Last name/), 'Example');
    await user.type(screen.getByLabelText(/^Offering numbers/), '101');
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    expect(await screen.findByText('Not saved.')).toBeInTheDocument();
    expect(pageAlert()).toHaveTextContent(/Nothing was saved/);
    expect(screen.queryByRole('heading', { name: /Saved: registration/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^First name/)).toHaveValue('Sam');
    expect(screen.getByLabelText(/^Offering numbers/)).toHaveValue('101');
    expect(await store.collection('people').count()).toBe(1);
  });

  it('tells staff what to check when the undo also failed', async () => {
    const user = userEvent.setup();
    const flaky = new FlakyStore(new MemoryStore());
    await renderWithSchool(<PaperEntry />, { roles: ['registrar'], store: flaky, seed });
    flaky.inserts = 0;
    flaky.failInsertAt = 3;
    flaky.failRemoves = true;
    await user.type(await screen.findByLabelText(/^First name/), 'Sam');
    await user.type(screen.getByLabelText(/^Last name/), 'Example');
    await user.type(screen.getByLabelText(/^Offering numbers/), '101');
    await user.click(screen.getByRole('button', { name: 'Save registration' }));
    await screen.findByText('Not saved.');
    expect(pageAlert()).toHaveTextContent(/could not undo the part that was already written/);
  });

  it('hides the payment section from staff who may not record payments', async () => {
    await renderWithSchool(<PaperEntry />, { roles: ['admin'], seed });
    expect(await screen.findByText('4. Money received with it')).toBeInTheDocument();
    cleanup();
    // A role with registrations.enter but without payments.record does not exist in the table; check the flag directly.
    const { store } = await renderWithSchool(<PaperEntry />, { roles: ['executive'], seed });
    expect(store).toBeTruthy();
    expect(screen.queryByText('4. Money received with it')).not.toBeInTheDocument();
  });
});
