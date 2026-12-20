/** The directory: search, add, import, export, and the way to the duplicate review. */
import { useMemo, useState } from 'react';
import { Download, Search, Upload, UserPlus, Users } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import { duplicateCandidates } from '../../../core/merge';
import { useAuth, useCanSeeEmail, usePermission, useQuery, useSettings, useStore } from '../../../core/react';
import { formatDate, formatPhone } from '../../../core/text';
import { EmptyState, Notice, PageHeader, TextField, useToast } from '../../../ui';
import { datedFileName, downloadCsv } from './csv';
import { peopleExportRows } from './exportPeople';
import { ImportPeople } from './ImportPeople';
import { PersonForm } from './PersonForm';
import { MEMBER_STATUS_LABELS, byName, matchesPerson, plural } from './shared';

const PAGE = 100;

interface Props {
  onOpenPerson: (id: string) => void;
  onShowDuplicates: () => void;
}

export function PeopleList({ onOpenPerson, onShowDuplicates }: Props) {
  const store = useStore();
  const { user } = useAuth();
  const toast = useToast();
  const canEdit = usePermission('people.edit');
  const canMerge = usePermission('people.merge');
  const canExport = usePermission('data.export');
  // Adding people from a CSV file (people.import). Restoring a backup, which
  // replaces everything, is data.import and lives on Data & storage.
  const canImport = usePermission('people.import') && canEdit;
  const showContact = usePermission('people.viewContact');
  // Email addresses only, for viewers without people.viewContact (people.viewEmail).
  const showEmail = useCanSeeEmail();
  const { data: settings } = useSettings();
  const people = useQuery('people');
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);

  const live = useMemo(() => people.data.filter(p => !p.mergedIntoId).sort(byName), [people.data]);
  const matches = useMemo(() => live.filter(p => matchesPerson(p, search, showContact, showEmail)), [live, search, showContact, showEmail]);
  const duplicateCount = useMemo(() => (canMerge ? duplicateCandidates(people.data).length : 0), [people.data, canMerge]);

  const exportCsv = async () => {
    const rows = peopleExportRows(live, settings?.customFields ?? [], showContact, showEmail);
    if (!downloadCsv(datedFileName('schola-people'), rows)) {
      toast.error('This device cannot save files from here. Try Schola in a web browser or the desktop app.');
      return;
    }
    await recordAudit(store, user, {
      action: 'export', collection: 'people',
      summary: `Exported ${plural(live.length, 'person', 'people')} to CSV${showContact ? ' (with contact details)'
        : showEmail ? ' (with email addresses, without other contact details)' : ' (without contact details)'}.`,
    });
    toast.info(`Exported ${plural(live.length, 'person', 'people')}.`);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="People"
        description="Everyone the school deals with as a learner or contact. Open a person to see their registrations, payments and attendance."
        actions={
          <>
            {canEdit && (
              <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
                <UserPlus className="w-5 h-5" aria-hidden="true" />Add a person
              </button>
            )}
            {canImport && (
              <button type="button" className="btn-secondary" onClick={() => setImporting(true)}>
                <Upload className="w-5 h-5" aria-hidden="true" />Import from CSV
              </button>
            )}
            {canExport && (
              <button type="button" className="btn-secondary" onClick={() => { void exportCsv(); }} disabled={live.length === 0}>
                <Download className="w-5 h-5" aria-hidden="true" />Export people (CSV)
              </button>
            )}
          </>
        }
      />

      {canMerge && duplicateCount > 0 && (
        <Notice
          tone="warning"
          title={`${plural(duplicateCount, 'pair of records looks', 'pairs of records look')} like they could be the same person`}
          action={<button type="button" className="btn-secondary" onClick={onShowDuplicates}>Review possible duplicates</button>}
        >
          Nothing is merged automatically. Compare each pair and decide.
        </Notice>
      )}

      <div className="card space-y-4">
        <div className="relative max-w-xl">
          <TextField
            label="Search people"
            type="search"
            optional
            help={showContact ? 'Type part of a name, an email address, or some digits of a phone number.'
              : showEmail ? 'Type part of a name or an email address.' : 'Type part of a name.'}
            value={search}
            onChange={e => { setSearch(e.target.value); setShown(PAGE); }}
          />
          <Search className="w-5 h-5 text-gray-500 absolute right-3 bottom-3 pointer-events-none" aria-hidden="true" />
        </div>
        <p className="text-base text-gray-800" role="status" aria-live="polite">
          {people.loading ? 'Loading…' : search.trim()
            ? `${plural(matches.length, 'person matches', 'people match')} “${search.trim()}”.`
            : `${plural(live.length, 'person', 'people')} in the directory.`}
        </p>
      </div>

      {people.error && <Notice tone="danger" title="The list could not be loaded">{people.error}</Notice>}

      {!people.loading && live.length === 0 ? (
        <EmptyState icon={<Users className="w-10 h-10" />} title="No people yet">
          People are added when they register, or you can add them here{canImport ? ' or import a CSV file' : ''}.
        </EmptyState>
      ) : matches.length > 0 && (
        <div className="card p-0 overflow-x-auto">
          <table className="w-full min-w-[36rem]">
            <caption className="sr-only">People</caption>
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th scope="col" className="table-header">Name</th>
                {showEmail && <th scope="col" className="table-header">Email</th>}
                {showContact && <th scope="col" className="table-header">Phone</th>}
                <th scope="col" className="table-header">Membership</th>
                {!showContact && <th scope="col" className="table-header">Added</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {matches.slice(0, shown).map(p => (
                <tr key={p.id} className="hover:bg-gray-50">
                  <th scope="row" className="table-cell text-base text-left">
                    <button type="button" className="btn-ghost min-h-[44px] -ml-3 text-base text-left" onClick={() => onOpenPerson(p.id)}>
                      {p.lastName}, {p.firstName}<span className="sr-only">: open record</span>
                    </button>
                  </th>
                  {showEmail && <td className="table-cell text-base break-all">{p.email}</td>}
                  {showContact && <td className="table-cell text-base whitespace-nowrap">{p.phone ? formatPhone(p.phone) : ''}</td>}
                  <td className="table-cell text-base">{MEMBER_STATUS_LABELS[p.memberStatus] ?? p.memberStatus}</td>
                  {!showContact && <td className="table-cell text-base">{formatDate(p.createdAt.slice(0, 10))}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          {matches.length > shown && (
            <div className="p-4 border-t border-gray-200 flex items-center gap-4 flex-wrap">
              <p className="text-base text-gray-800">Showing {shown} of {matches.length}.</p>
              <button type="button" className="btn-secondary" onClick={() => setShown(n => n + PAGE)}>Show {Math.min(PAGE, matches.length - shown)} more</button>
            </div>
          )}
        </div>
      )}

      {adding && (
        <PersonForm
          person={null}
          people={people.data}
          onClose={() => setAdding(false)}
          onSaved={p => { setAdding(false); onOpenPerson(p.id); }}
          onOpenPerson={id => { setAdding(false); onOpenPerson(id); }}
        />
      )}
      {importing && (
        <ImportPeople
          onClose={() => setImporting(false)}
          onShowDuplicates={canMerge ? () => { setImporting(false); onShowDuplicates(); } : undefined}
        />
      )}
    </div>
  );
}
