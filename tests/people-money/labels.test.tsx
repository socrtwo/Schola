/** Address labels from the list of people. */
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Role } from '../../src/core/roles';
import People from '../../src/pages/admin/People';
import { person } from '../helpers/factories';
import { renderWithSchool } from '../helpers/renderWithSchool';
import { captureDownloads } from '../publicity/helpers';

let captured: ReturnType<typeof captureDownloads>;
beforeEach(() => { captured = captureDownloads(); });
afterEach(() => { captured.restore(); cleanup(); });

const home = { street: '1 Oak St', city: 'Sampletown', state: 'MD', zip: '20000' };
async function open(roles: Role[]) {
  const out = await renderWithSchool(<People />, { roles, seed: async s => {
    const add = (over: object) => s.collection('people').insert(person(over));
    await add({ firstName: 'Ann', lastName: 'Able', ...home });
    await add({ firstName: 'Bo', lastName: 'Able', ...home });
    await add({ firstName: 'Cy', lastName: 'Cole', ...home, street: '2 Elm St', contactPrefs: { email: true, sms: false, mail: false } });
    await add({ firstName: 'Di', lastName: 'Dune', street: '', city: 'Sampletown' });
  } });
  await screen.findByText('4 people in the directory.');
  return { ...out, user: userEvent.setup() };
}

describe('address labels', () => {
  it('counts labels and sheets, names who has no address, and keeps a record of the export', async () => {
    const { store, user } = await open(['registrar']);
    await user.click(screen.getByRole('button', { name: 'Address labels' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('status')).toHaveTextContent('1 label on 1 sheet.');
    expect(dialog.getByText('1 person has no complete address and is left out')).toBeInTheDocument();
    expect(dialog.getByText('Di Dune')).toBeInTheDocument();
    await user.click(dialog.getByRole('checkbox', { name: 'One label for people at the same address' }));
    await user.click(dialog.getByRole('checkbox', { name: 'Leave out people who do not want letters' }));
    expect(dialog.getByRole('status')).toHaveTextContent('3 labels on 1 sheet.');
    const first = dialog.getByLabelText('First free label on the sheet');
    await user.clear(first);
    await user.type(first, '31');
    expect(dialog.getByText('Enter a number from 1 to 30.')).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Make the PDF' })).toBeDisabled();
    await user.clear(first);
    await user.type(first, '29');
    expect(dialog.getByRole('status')).toHaveTextContent('3 labels on 2 sheets.');
    await user.click(dialog.getByRole('button', { name: 'Make the PDF' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), { timeout: 8000 });
    expect(captured.files[0].name).toMatch(/^address-labels-\d{4}-\d\d-\d\d\.pdf$/);
    expect(await captured.files[0].text()).toMatch(/^%PDF-/);
    expect((await store.collection('audit').list()).map(a => a.summary)).toContain('Made address labels for 3 people (with their addresses).');
  });
  it('can be for the people found', async () => {
    const { user } = await open(['registrar']);
    await user.type(screen.getByRole('searchbox'), 'able');
    await user.click(screen.getByRole('button', { name: 'Address labels' }));
    expect(screen.getByLabelText('For whom')).toHaveDisplayValue('The people found with “able”');
    expect(within(screen.getByRole('dialog')).getByRole('status')).toHaveTextContent('1 label on 1 sheet.');
  });
});
