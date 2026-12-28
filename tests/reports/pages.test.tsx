/** The Reports page on the demonstration school: the list, one report, its files, building and keeping one. */
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CollectionName, SavedReport } from '../../src/core/model';
import type { Role } from '../../src/core/roles';
import type { DataStore } from '../../src/core/store';
import { MemoryStore } from '../../src/core/memoryStore';
import { EMPTY } from '../../src/core/reports/types';
import Reports from '../../src/pages/admin/Reports';
import { captureDownloads, FailingStore, renderPage } from '../publicity/helpers';
import { demo } from './helpers';

let captured: ReturnType<typeof captureDownloads>;
beforeEach(() => { captured = captureDownloads(); });
afterEach(() => { captured.restore(); cleanup(); });

const data = demo();
const kept = (over: Partial<SavedReport> = {}) => ({
  name: 'Kept by somebody', parts: [{ ...EMPTY, title: '', subject: 'offerings', columns: ['offering.title'] }], ownerUserId: 'someone-else', ownerName: 'Sam Example', shared: false, ...over,
});
type Kept = ReturnType<typeof kept>;

async function open(route: string, { roles = ['admin'], reports = [], store }: { roles?: Role[]; reports?: (Kept & { id?: string })[]; store?: MemoryStore } = {}) {
  const seed = async (s: DataStore) => {
    for (const [name, list] of Object.entries(data)) if (name !== 'settings' && name !== 'audit') await s.collection(name as CollectionName).putMany(list as never);
    for (const r of reports) await s.collection('savedReports').insert(r as never);
  };
  const out = await renderPage(<Reports />, { roles, seed, store, route: `/admin/reports${route}`, settings: data.settings![0] });
  return { ...out, user: userEvent.setup() };
}
const made = () => screen.findByText(/^Made \w+ \d/, undefined, { timeout: 8000 });
const link = (name: RegExp) => screen.findByRole('link', { name });

describe('the list of reports', () => {
  it('opens first, finds reports by their words and lists what others share', async () => {
    const { user } = await open('', { roles: ['reports'], reports: [kept(), kept({ name: 'Shared by Sam', shared: true })] });
    expect(await link(/^Term report/)).toHaveAttribute('href', '/admin/reports?report=term-report');
    expect(await link(/^Shared by Sam/)).toHaveTextContent('Made by Sam Example, shared with everybody who sees reports');
    expect(screen.queryByText('Kept by somebody')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Find a report'), 'waitl');
    await waitFor(() => expect(screen.queryByRole('link', { name: /^Term report/ })).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: /^Waitlists/ })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Find a report'), 'zzz');
    expect(await screen.findByText(/No report has “waitlzzz”/)).toBeInTheDocument();
  });

  it('leaves out the reports an account has no records for, and says so', async () => {
    await open('', { roles: ['program-chair'] });
    await link(/^Term report/);
    expect(screen.queryByRole('link', { name: /^Money received/ })).not.toBeInTheDocument();
    expect(screen.getByText(/not listed, because .* your account does not show/)).toBeInTheDocument();
  });

  it('shows an administrator everybody’s reports', async () => {
    await open('', { reports: [kept()] });
    expect(await link(/^Kept by somebody/)).toHaveTextContent('Made by Sam Example, not shared');
  });
});

describe('one report', () => {
  it('shows charts and tables, and makes PDF, Excel and CSV files that are written down in the audit trail', async () => {
    const { user, store } = await open('?report=term-report');
    await made();
    expect(screen.getByRole('heading', { name: 'Term report', level: 1 })).toBeInTheDocument();
    expect(screen.getAllByRole('img').length).toBeGreaterThan(1);
    expect(screen.getByRole('group', { name: 'Money received' })).toHaveTextContent(/\$[\d,]+\.\d\d.*\$[\d,]+\.\d\d in /);
    for (const [name, start] of [['PDF file', '%PDF-'], ['Excel file', 'PK'], ['CSV file', '']] as const) {
      const before = captured.files.length;
      await user.click(screen.getByRole('button', { name }));
      await waitFor(() => expect(captured.files).toHaveLength(before + 1), { timeout: 8000 });
      expect((await captured.files[before].text()).slice(0, start.length)).toBe(start);
      await waitFor(() => expect(screen.getByRole('button', { name })).toBeEnabled());
    }
    expect(captured.files.map(f => f.name.replace(/\d{4}-\d\d-\d\d/, 'DAY'))).toEqual(['Term-report-DAY.pdf', 'Term-report-DAY.xlsx', 'Term-report-DAY.csv']);
    expect(await captured.files[2].text()).toContain('How registrations came in');
    const audit = await store.collection('audit').list();
    expect(audit.filter(a => a.action === 'export').map(a => a.summary)).toEqual(expect.arrayContaining([
      expect.stringMatching(/“Term report” as a PDF file/), expect.stringMatching(/as an Excel file/), expect.stringMatching(/as a CSV file/),
    ]));
  }, 30_000);

  it('covers the terms that are chosen', async () => {
    const { user } = await open('?report=categories');
    await made();
    const terms = screen.getByLabelText('Terms');
    expect(within(terms).getAllByRole('option')[0]).toHaveTextContent('The current term and the one before');
    await user.selectOptions(terms, within(terms).getByRole('option', { name: 'Fall 2026' }));
    await waitFor(() => expect(screen.getByRole('list', { name: 'What this report covers' })).toHaveTextContent('Term: Fall 2026'));
    await user.selectOptions(terms, 'several');
    expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(1);
  });

  it('starts with the term in the address', async () => {
    const id = data.terms!.find(t => t.name === 'Fall 2026')!.id;
    await open(`?report=full&term=${id}`);
    await made();
    expect(screen.getByLabelText('Terms')).toHaveValue(`term:${id}`);
    expect(screen.getByRole('list', { name: 'What this report covers' })).toHaveTextContent('Term: Fall 2026');
  });

  it('offers no files to an account that may only read', async () => {
    await open('?report=term-report', { roles: ['executive'] });
    await made();
    expect(screen.queryByRole('button', { name: /file$/ })).not.toBeInTheDocument();
    expect(screen.getByText(/may read reports, but not download them/)).toBeInTheDocument();
  });

  it('does not open somebody’s report that is not shared, nor one that is gone', async () => {
    await open('?report=r1', { roles: ['reports'], reports: [{ ...kept(), id: 'r1' }] });
    expect(await screen.findByText(/It was deleted, or it is not shared with you/)).toBeInTheDocument();
    cleanup();
    await open('?report=nothing');
    expect(await screen.findByText(/This report is not here/)).toBeInTheDocument();
  });

  it('is deleted only by those who may, after asking', async () => {
    const reports = [{ ...kept({ shared: true }), id: 'r1' }];
    await open('?report=r1', { roles: ['reports'], reports });
    await made();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Make my own version' })).toBeInTheDocument();
    cleanup();
    const { user, store } = await open('?report=r1', { reports });
    await made();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Yes, delete it' }));
    expect(await link(/^Term report/)).toBeInTheDocument();
    expect((await store.collection('savedReports').list()).some(r => r.id === 'r1')).toBe(false);
  });
});

describe('building a report', () => {
  it('puts one together from scratch, keeps it and opens it', async () => {
    const { user, store } = await open('?build=new', { roles: ['reports'] });
    await made();
    await user.selectOptions(screen.getByLabelText('Subject'), 'offerings');
    await user.selectOptions(screen.getByLabelText('What should it show?'), 'totals');
    await user.selectOptions(screen.getByLabelText('Group by'), 'offering.category');
    await user.selectOptions(screen.getByLabelText('Put next to each other'), 'terms');
    expect(screen.getByLabelText('Terms')).toHaveValue('mode:current-previous');
    await user.selectOptions(screen.getByLabelText('Chart'), 'column');
    const result = screen.getByRole('region', { name: 'The result' });
    await waitFor(() => expect(within(result).getByRole('img')).toBeInTheDocument());
    expect(within(result).getByRole('columnheader', { name: 'Change in %' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save this report' }));
    expect(await screen.findByText('Not saved.')).toBeInTheDocument();
    expect(await store.collection('savedReports').count()).toBe(data.savedReports!.length);
    await user.type(screen.getByLabelText('Name of the report'), 'Offerings by subject');
    await user.click(screen.getByRole('checkbox', { name: /Share it with everybody/ }));
    await user.click(screen.getByRole('button', { name: 'Save this report' }));
    expect(await screen.findByRole('heading', { name: 'Offerings by subject', level: 1 })).toBeInTheDocument();
    const saved = (await store.collection('savedReports').list()).find(r => r.name === 'Offerings by subject')!;
    expect(saved).toMatchObject({ ownerUserId: 'test-user', ownerName: 'Test User', shared: true });
    expect(saved.parts[0]).toMatchObject({ subject: 'offerings', layout: 'totals', compare: 'terms', chart: 'column', groups: [{ field: 'offering.category' }] });
    expect(screen.getByRole('link', { name: 'Change this report' })).toBeInTheDocument();
  }, 30_000);

  it('offers every field an account may see, moves and names columns, and picks lines by a condition', async () => {
    const { user } = await open('?build=new');
    await made();
    await user.selectOptions(screen.getByLabelText('Subject'), 'offerings');
    await user.click(screen.getByRole('button', { name: 'Choose columns' }));
    const dialog = await screen.findByRole('dialog', { name: 'Choose columns' });
    expect(within(dialog).getAllByRole('checkbox').length).toBeGreaterThan(40);
    await user.type(within(dialog).getByLabelText('Find a field'), 'waitl');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Waitlisted' }));
    await user.click(within(dialog).getByRole('button', { name: /^Done/ }));
    const result = screen.getByRole('region', { name: 'The result' });
    const heads = () => within(result).getAllByRole('columnheader').map(h => h.textContent);
    await waitFor(() => expect(heads()).toContain('Waitlisted'));
    const at = heads().indexOf('Waitlisted');
    await user.click(screen.getByRole('button', { name: 'Move Waitlisted to the left' }));
    await waitFor(() => expect(heads().indexOf('Waitlisted')).toBe(at - 1));
    await user.click(screen.getByRole('button', { name: 'Give Waitlisted another heading' }));
    await user.type(screen.getByLabelText(/Heading for Waitlisted/), 'Hoping for a place');
    await waitFor(() => expect(heads()).toContain('Hoping for a place'));

    const rows = () => within(result).getAllByRole('row').length;
    const before = rows();
    await user.click(screen.getByRole('button', { name: 'Add a condition' }));
    const last = screen.getAllByRole('group', { name: /^Condition \d/ }).at(-1)!;
    await user.selectOptions(within(last).getByLabelText('Field'), 'offering.category');
    await user.type(within(last).getByLabelText('What'), 'Arts');
    await waitFor(() => expect(rows()).toBeLessThan(before));
  }, 30_000);

  it('asks before what was put together is lost', async () => {
    const { user } = await open('?build=pace');
    await made();
    await user.type(screen.getByLabelText('Name of the report'), '!');
    await user.click(screen.getByRole('button', { name: 'Back to the report' }));
    const dialog = await screen.findByRole('dialog', { name: 'Leave without saving?' });
    await user.click(within(dialog).getByRole('button', { name: 'Stay here' }));
    expect(screen.getByLabelText('Name of the report')).toHaveValue('How fast registrations come in (my version)!');
    await user.click(screen.getByRole('button', { name: 'Back to the report' }));
    await user.click(await screen.findByRole('button', { name: 'Yes, leave' }));
    expect(await screen.findByRole('heading', { name: 'How fast registrations come in', level: 1 })).toBeInTheDocument();
  });

  it('changes an own report, and never says it is saved when it is not', async () => {
    const store = new FailingStore(['savedReports']);
    const { user } = await open('?build=r1', { roles: ['reports'], store, reports: [{ ...kept({ ownerUserId: 'test-user' }), id: 'r1' }] });
    await made();
    const name = screen.getByLabelText('Name of the report');
    await user.clear(name);
    await user.type(name, 'Another name');
    store.failNow = true;
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect((await screen.findAllByText(/^Not saved\./)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/^Saved/)).not.toBeInTheDocument();
    expect(name).toHaveValue('Another name');
    store.failNow = false;
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('heading', { name: 'Another name', level: 1 })).toBeInTheDocument();
    expect((await store.collection('savedReports').get('r1'))?.version).toBe(2);
  });

  it('makes a copy of a report that belongs to somebody else', async () => {
    const { user, store } = await open('?build=r1', { roles: ['reports'], reports: [{ ...kept({ shared: true }), id: 'r1' }] });
    await made();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save this report' }));
    await screen.findByRole('heading', { name: 'Kept by somebody (my version)', level: 1 });
    const all = await store.collection('savedReports').list();
    expect(all.find(r => r.id === 'r1')).toMatchObject({ name: 'Kept by somebody', ownerUserId: 'someone-else' });
    expect(all.find(r => r.name.endsWith('(my version)'))).toMatchObject({ ownerUserId: 'test-user', shared: false });
  });

  it('works on a report of several parts', async () => {
    const { user } = await open('?build=term-report');
    await made();
    expect(screen.getByText(/figures at the top of the ready-made report are not part/)).toBeInTheDocument();
    const list = within(screen.getByRole('region', { name: 'Parts of the report' }));
    const n = list.getAllByRole('listitem').length;
    expect(n).toBeGreaterThan(3);
    await user.click(list.getByRole('button', { name: /^2\. / }));
    await user.click(list.getByRole('button', { name: 'Remove' }));
    expect(list.getAllByRole('listitem')).toHaveLength(n - 1);
    await user.selectOptions(screen.getByLabelText('Show here'), 'all');
    const result = within(screen.getByRole('region', { name: 'The result' }));
    await waitFor(() => expect(result.getAllByRole('table').length).toBeGreaterThan(2));
  });
});

describe('things to check', () => {
  it('lists slips with the way to where they are put right, and hands them out as a file', async () => {
    const { user, store } = await open('?tab=check');
    expect(await screen.findByText(/things? to look at\.$/)).toBeInTheDocument();
    const links = screen.getAllByRole('link').filter(a => a.getAttribute('href')?.startsWith('/admin/') && a.closest('section[aria-labelledby^="check-"]'));
    expect(links.length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: /CSV/ }));
    await waitFor(() => expect(captured.files).toHaveLength(1));
    expect(await captured.files[0].text()).toContain('What was found');
    expect((await store.collection('offerings').list()).length).toBe(data.offerings!.length);
  });
  it('says which checks found nothing and leaves out those the account cannot make', async () => {
    await open('?tab=check', { roles: ['information-manager'] });
    expect(await screen.findByText(/to look at\.$|looks like a slip/)).toBeInTheDocument();
    expect(screen.queryByText(/payment|deposit/i)).not.toBeInTheDocument();
  });
});
