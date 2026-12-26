import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StorageError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import { SETTINGS_ID, type CustomFieldDef } from '../../src/core/model';
import type { DataStore } from '../../src/core/store';
import People from '../../src/pages/admin/People';
import { personDetail } from '../../src/pages/admin/people/shared';
import { offering, person } from '../helpers/factories';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { attendance, enrollment, payment, registration } from './fixtures';
import { failing } from './failing';

afterEach(cleanup);

const medical: CustomFieldDef = { key: 'medical', label: 'Medical notes', entity: 'person', type: 'text', sensitive: true, order: 2 };
const shirt: CustomFieldDef = { key: 'shirt', label: 'T-shirt size', entity: 'person', type: 'choice', options: ['S', 'M', 'L'], order: 1 };

async function withFields(s: DataStore) {
  const settings = (await s.collection('settings').get(SETTINGS_ID))!;
  await s.collection('settings').update(SETTINGS_ID, { customFields: [...settings.customFields, medical, shirt] });
}

describe('People list', () => {
  it('lists people by last name, hides merged records, and searches name, email and phone digits', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<People />, {
      roles: ['registrar'],
      seed: async s => {
        const ann = await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Zed', email: 'ann@example.org', phone: '(555) 555-0142' }));
        await s.collection('people').insert(person({ firstName: 'Bo', lastName: 'Able', email: 'bo@example.org', phone: '555-0150' }));
        await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Zed', email: 'old@example.org', mergedIntoId: ann.id }));
      },
    });
    await screen.findByText('2 people in the directory.');
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map(r => within(r).getAllByRole('button')[0].textContent)).toEqual(['Able, Bo: open record', 'Zed, Ann: open record']);
    expect(screen.queryByText('old@example.org')).not.toBeInTheDocument();

    const box = screen.getByLabelText(/Search people/);
    await user.type(box, '0142');
    expect(screen.getByText(/1 person matches/)).toBeInTheDocument();
    expect(screen.getByText('ann@example.org')).toBeInTheDocument();
    await user.clear(box);
    await user.type(box, 'bo@exam');
    expect(screen.getByText('bo@example.org')).toBeInTheDocument();
    expect(screen.queryByText('ann@example.org')).not.toBeInTheDocument();
  });

  it('hides contact details, phone search and sensitive fields from staff without people.viewContact', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<People />, {
      roles: ['treasurer'],
      seed: async s => {
        await withFields(s);
        await s.collection('people').insert(person({
          firstName: 'Ann', lastName: 'Zed', email: 'ann@example.org', phone: '555-0142', birthDate: '1950-03-14',
          accessibilityNeeds: 'Needs a ramp', notes: 'Prefers mornings', custom: { medical: 'Private note', shirt: 'M' },
        }));
      },
    });
    await screen.findByText('1 person in the directory.');
    expect(screen.queryByText('ann@example.org')).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Phone' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add a person/ })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/Search people/), '0142');
    expect(screen.getByText(/0 people match/)).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/Search people/));
    await user.click(screen.getByRole('button', { name: /Zed, Ann/ }));
    await screen.findByRole('heading', { name: 'Ann Zed', level: 1 });
    expect(screen.getByText('T-shirt size')).toBeInTheDocument();
    expect(screen.queryByText('Medical notes')).not.toBeInTheDocument();
    expect(screen.queryByText('Private note')).not.toBeInTheDocument();
    expect(screen.queryByText('ann@example.org')).not.toBeInTheDocument();
    for (const hidden of ['Date of birth', /1950/, 'Accessibility needs', /ramp/, 'Notes', /mornings/]) {
      expect(screen.queryByText(hidden), String(hidden)).not.toBeInTheDocument();
    }
    expect(screen.getByText(/Contact details and private notes are hidden/)).toBeInTheDocument();
  });
});

describe('Publicity: email addresses only (people.viewEmail)', () => {
  it('shows and searches email addresses, but not phone numbers, addresses or sensitive fields', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<People />, {
      roles: ['publicity'],
      seed: async s => {
        await withFields(s);
        await s.collection('people').insert(person({
          firstName: 'Ann', lastName: 'Zed', email: 'ann@example.org', phone: '555-0142', street: '1 Example Way', city: 'Springfield',
          birthDate: '1950-03-14', accessibilityNeeds: 'Needs a ramp', notes: 'Prefers mornings',
          emergencyContactName: 'Bo Zed', custom: { medical: 'Private note', shirt: 'M' },
        }));
      },
    });
    await screen.findByText('1 person in the directory.');
    expect(screen.getByRole('columnheader', { name: 'Email' })).toBeInTheDocument();
    expect(screen.getByText('ann@example.org')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Phone' })).not.toBeInTheDocument();
    expect(screen.queryByText(/555/)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/Search people/), 'ann@exam');
    expect(screen.getByText(/1 person matches/)).toBeInTheDocument();
    await user.clear(screen.getByLabelText(/Search people/));
    await user.type(screen.getByLabelText(/Search people/), '0142');
    expect(screen.getByText(/0 people match/)).toBeInTheDocument();
    await user.clear(screen.getByLabelText(/Search people/));

    await user.click(screen.getByRole('button', { name: /Zed, Ann/ }));
    await screen.findByRole('heading', { name: 'Ann Zed', level: 1 });
    expect(screen.getByText('ann@example.org')).toBeInTheDocument();
    for (const hidden of [/555/, /Example Way/, /Springfield/, /Bo Zed/, /^Private note$/, /1950/, /ramp/, /mornings/, 'Medical notes', 'Date of birth', 'Notes', 'Phone', 'Address', 'Emergency contact']) {
      expect(screen.queryByText(hidden), String(hidden)).not.toBeInTheDocument();
    }
    expect(screen.getByText(/your account may see only email addresses/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Import from CSV/ })).not.toBeInTheDocument();
  });
});

describe('Private details (people.viewContact)', () => {
  it('are shown to a registrar', async () => {
    const user = userEvent.setup();
    await renderWithSchool(<People />, {
      roles: ['registrar'],
      seed: async s => { await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Zed', birthDate: '1950-03-14', accessibilityNeeds: 'Needs a ramp', notes: 'Prefers mornings' })); },
    });
    await user.click(await screen.findByRole('button', { name: /Zed, Ann/ }));
    await screen.findByRole('heading', { name: 'Ann Zed', level: 1 });
    for (const shown of [/1950/, 'Needs a ramp', 'Prefers mornings']) expect(screen.getByText(shown)).toBeInTheDocument();
  });

  it('a birth date never tells two people apart for someone who may not see it', () => {
    const p = { ...person({ email: '', phone: '', city: '', birthDate: '1950-03-14' }), id: 'p', version: 1, createdAt: '2026-01-05T00:00:00.000Z', updatedAt: '' };
    expect(personDetail(p, true)).toMatch(/^born .*1950/);
    expect(personDetail(p, false)).toMatch(/^added /);
    expect(personDetail(p, false, true)).toMatch(/^added /);
  });
});

describe('Adding and changing a person', () => {
  it('adds a person, records an audit entry and opens their record', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<People />, { roles: ['registrar'], seed: withFields });
    await user.click(await screen.findByRole('button', { name: /Add a person/ }));
    const dialog = screen.getByRole('dialog', { name: 'Add a person' });
    await user.type(within(dialog).getByLabelText('First name'), 'Cleo');
    await user.type(within(dialog).getByLabelText('Last name'), 'Example');
    await user.type(within(dialog).getByLabelText(/^Email/), 'cleo@example.org');
    await user.type(within(dialog).getByLabelText(/^Phone/), '555-0177');
    await user.selectOptions(within(dialog).getByLabelText(/T-shirt size/), 'L');
    await user.type(within(dialog).getByLabelText(/Medical notes/), 'Allergic to bees');
    await user.click(within(dialog).getByRole('button', { name: 'Add person' }));

    await screen.findByRole('heading', { name: 'Cleo Example', level: 1 });
    expect(screen.getByText('Added Cleo Example.')).toBeInTheDocument();
    const [saved] = await store.collection('people').list();
    expect(saved).toMatchObject({ firstName: 'Cleo', lastName: 'Example', email: 'cleo@example.org', phone: '555-0177', custom: { shirt: 'L', medical: 'Allergic to bees' } });
    const audit = await store.collection('audit').list();
    expect(audit).toMatchObject([{ action: 'create', collection: 'people', recordId: saved.id }]);
  });

  it('refuses to add someone already here (same name and email) and warns about a same-name person', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<People />, {
      roles: ['registrar'],
      seed: async s => { await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Lee', email: 'ann@example.org', phone: '' })); },
    });
    await user.click(await screen.findByRole('button', { name: /Add a person/ }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('First name'), 'Ann');
    await user.type(within(dialog).getByLabelText('Last name'), 'Lee');
    await user.type(within(dialog).getByLabelText(/^Email/), 'ANN@example.org');
    expect(within(dialog).getByText('This person is already in the directory')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Add person' })).toBeDisabled();

    await user.clear(within(dialog).getByLabelText(/^Email/));
    await user.type(within(dialog).getByLabelText(/^Email/), 'ann.other@example.org');
    await user.click(within(dialog).getByRole('button', { name: 'Add person' }));
    expect(await within(dialog).findByText('Someone similar is already in the directory')).toBeInTheDocument();
    expect(await store.collection('people').count()).toBe(1);
    await user.click(within(dialog).getByRole('button', { name: 'Add as a different person' }));
    await screen.findByRole('heading', { name: 'Ann Lee', level: 1 });
    expect(await store.collection('people').count()).toBe(2);
  });

  it('shows the reason and keeps the input when the device refuses to save', async () => {
    const user = userEvent.setup();
    const inner = new MemoryStore();
    const store = failing(inner, 'people', 'insert', new StorageError('write-failed', 'quota'));
    await renderWithSchool(<People />, { roles: ['registrar'], store });
    await user.click(await screen.findByRole('button', { name: /Add a person/ }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('First name'), 'Cleo');
    await user.type(within(dialog).getByLabelText('Last name'), 'Example');
    await user.click(within(dialog).getByRole('button', { name: 'Add person' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(/storage is full or refused the change/);
    expect(within(dialog).getByLabelText('First name')).toHaveValue('Cleo');
    expect(screen.queryByText(/^Added/)).not.toBeInTheDocument();
    expect(await inner.collection('people').count()).toBe(0);
  });

  it('asks to reload when someone else changed the record, keeping what was typed', async () => {
    const user = userEvent.setup();
    let id = '';
    const { store } = await renderWithSchool(<People />, {
      roles: ['registrar'],
      seed: async s => { id = (await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Lee', notes: 'first' }))).id; },
    });
    await user.click(await screen.findByRole('button', { name: /Lee, Ann/ }));
    await user.click(await screen.findByRole('button', { name: /Change details/ }));
    const dialog = screen.getByRole('dialog');
    const notes = within(dialog).getByLabelText(/^Notes/);
    await user.clear(notes);
    await user.type(notes, 'mine');
    await store.collection('people').update(id, { notes: 'theirs' });
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(/Someone else changed this record/);
    expect(within(dialog).getByLabelText(/^Notes/)).toHaveValue('mine');
    expect((await store.collection('people').get(id))!.notes).toBe('theirs');

    await user.click(within(dialog).getByRole('button', { name: 'Load the latest version' }));
    await waitFor(() => expect(within(dialog).getByLabelText(/^Notes/)).toHaveValue('theirs'));
    await user.clear(within(dialog).getByLabelText(/^Notes/));
    await user.type(within(dialog).getByLabelText(/^Notes/), 'merged by hand');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((await store.collection('people').get(id))!.notes).toBe('merged by hand');
    expect((await store.collection('audit').list()).map(a => a.action)).toEqual(['update']);
  });

  it('can clear a detail that was filled in', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<People />, {
      roles: ['registrar'], route: '/?person=p-ann',
      seed: async s => { await s.collection('people').insert({ ...person({ firstName: 'Ann', lastName: 'Lee', city: 'Springfield' }), id: 'p-ann' }); },
    });
    await user.click(await screen.findByRole('button', { name: /Change details/ }));
    await user.clear(within(screen.getByRole('dialog')).getByLabelText(/^City/));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((await store.collection('people').get('p-ann'))!.city).toBe('');
  });
});

describe('Person record', () => {
  it('shows registrations, places, payments, attendance and the balance', async () => {
    await renderWithSchool(<People />, {
      roles: ['registrar'], route: '/?person=p-ann',
      seed: async s => {
        const p = await s.collection('people').insert({ ...person({ firstName: 'Ann', lastName: 'Lee' }), id: 'p-ann' });
        const o = await s.collection('offerings').insert(offering({ title: 'Painting for Beginners' }));
        const r = await s.collection('registrations').insert(registration(p.id, { totalCents: 8500, confirmationCode: 'K7Q-4MD' }));
        await s.collection('enrollments').insert(enrollment(p.id, o.id, { registrationId: r.id }));
        await s.collection('payments').insert(payment({ personId: p.id, registrationId: r.id, amountCents: 5000, checkNumber: '1042' }));
        await s.collection('attendance').insert(attendance(p.id, o.id, '2026-09-08', true));
        await s.collection('attendance').insert(attendance(p.id, o.id, '2026-09-15', false));
      },
    });
    await screen.findByRole('heading', { name: 'Ann Lee', level: 1 });
    expect((await screen.findAllByText('Owes $35.00')).length).toBeGreaterThan(0);
    expect(await screen.findByText('K7Q-4MD')).toBeInTheDocument();
    expect(await screen.findByText('101 Painting for Beginners')).toBeInTheDocument();
    expect(await screen.findByText('Check 1042')).toBeInTheDocument();
    expect(await screen.findByText(/present at 1 meeting of 2 marked/)).toBeInTheDocument();
  });

  it('shows money only to staff who may see payments', async () => {
    await renderWithSchool(<People />, {
      roles: ['publicity'], route: '/?person=p-ann',
      seed: async s => {
        const p = await s.collection('people').insert({ ...person({ firstName: 'Ann', lastName: 'Lee' }), id: 'p-ann' });
        await s.collection('payments').insert(payment({ personId: p.id, amountCents: 5000 }));
      },
    });
    await screen.findByRole('heading', { name: 'Ann Lee', level: 1 });
    expect(screen.queryByRole('heading', { name: 'Balance' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Payments' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Change details/ })).not.toBeInTheDocument();
  });
});

describe('Export', () => {
  it('downloads a CSV and records an audit entry; needs data.export', async () => {
    const user = userEvent.setup();
    const created: Blob[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    vi.stubGlobal('URL', Object.assign(URL, {
      createObjectURL: (b: Blob) => { created.push(b); return 'blob:test'; },
      revokeObjectURL: () => undefined,
    }));
    const { store } = await renderWithSchool(<People />, {
      roles: ['registrar'],
      seed: async s => { await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Lee', email: 'ann@example.org' })); },
    });
    await user.click(await screen.findByRole('button', { name: /Export people/ }));
    await waitFor(async () => expect(await store.collection('audit').count()).toBe(1));
    const text = await created[0].text();
    expect(text).toContain('"First Name","Last Name","Student ID","Email"');
    expect(text).toContain('"Ann","Lee","","ann@example.org"');
    expect((await store.collection('audit').list())[0]).toMatchObject({ action: 'export', collection: 'people' });
    vi.unstubAllGlobals();
  });

  it('is not offered without data.export', async () => {
    await renderWithSchool(<People />, { roles: ['assistant-registrar'] });
    await screen.findByText(/in the directory/);
    expect(screen.queryByRole('button', { name: /Export people/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Import from CSV/ })).not.toBeInTheDocument();
  });
});

describe('Import from CSV (people.import)', () => {
  it('is offered to a registrar, who can import a file', async () => {
    const user = userEvent.setup();
    const { store } = await renderWithSchool(<People />, { roles: ['registrar'] });
    await screen.findByText(/in the directory/);
    await user.click(screen.getByRole('button', { name: /Import from CSV/ }));
    const dialog = screen.getByRole('dialog', { name: 'Import people from a CSV file' });
    const file = new File(['First Name,Last Name,Email\nCy,Ng,cy@example.org\n'], 'people.csv', { type: 'text/csv' });
    fireEvent.change(within(dialog).getByLabelText('CSV file of people'), { target: { files: [file] } });
    await user.click(await within(dialog).findByRole('button', { name: 'Import 1 person' }));
    expect(await within(dialog).findByText('Import finished')).toBeInTheDocument();
    expect((await store.collection('people').list()).map(p => p.email)).toEqual(['cy@example.org']);
  });

  it('is not offered to an assistant registrar (no people.import), or to anyone who cannot add people', async () => {
    await renderWithSchool(<People />, { roles: ['assistant-registrar'] });
    await screen.findByText(/in the directory/);
    expect(screen.getByRole('button', { name: /Add a person/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Import from CSV/ })).not.toBeInTheDocument();
    cleanup();
    await renderWithSchool(<People />, { roles: ['treasurer'] });
    await screen.findByText(/in the directory/);
    expect(screen.queryByRole('button', { name: /Import from CSV/ })).not.toBeInTheDocument();
  });
});
