/** The directory: search, add, import, export, and the way to the duplicate review. */
import { useMemo, useState } from 'react';
import { Download, Search, Tags, Upload, UserPlus, Users } from 'lucide-react';
import { recordAudit } from '../../../core/audit';
import { directoryRules, nextStudentNumbers } from '../../../core/directory';
import { duplicateCandidates, runAllOrNothing } from '../../../core/merge';
import { useAuth, useCanSeeEmail, usePermission, useQuery, useSettings, useStore } from '../../../core/react';
import { formatDate, formatPhone } from '../../../core/text';
import { ConfirmDialog, EmptyState, Notice, PageHeader, TableBox, TextField, useSave, useToast } from '../../../ui';
import { CSV_TYPE, useSaveFile } from '../../../ui/download';
import { datedFileName, toCsv } from './csv';
import { peopleExportRows } from './exportPeople';
import { ImportPeople } from './ImportPeople';
import { LabelsDialog } from './LabelsDialog';
import { PersonForm } from './PersonForm';
import { MEMBER_STATUS_LABELS, byName, homeInside, livesInside, matchesPerson, plural } from './shared';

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
  const [numbering, setNumbering] = useState(false);
  const [labels, setLabels] = useState(false);
  const save = useSave();
  const saveFile = useSaveFile();

  const live = useMemo(() => people.data.filter(p => !p.mergedIntoId).sort(byName), [people.data]);
  const matches = useMemo(() => live.filter(p => matchesPerson(p, search, showContact, showEmail)), [live, search, showContact, showEmail]);
  const duplicateCount = useMemo(() => (canMerge ? duplicateCandidates(people.data).length : 0), [people.data, canMerge]);

  const numbered = useMemo(() => live.some(p => p.studentNumber?.trim()), [live]);
  const inside = showContact && livesInside(settings);
  const pattern = directoryRules(settings).studentNumberPattern;
  const unnumbered = useMemo(() => (pattern.trim() && canEdit ? live.filter(p => !p.studentNumber?.trim()) : []), [live, pattern, canEdit]);

  /** Everyone without a student ID gets the next free one, in the order of their names: all of them or nobody. */
  const giveNumbers = async () => {
    const numbers = nextStudentNumbers(pattern, people.data, unnumbered.length);
    if (numbers.length < unnumbered.length) { toast.error('There are not enough numbers for everybody with this pattern. Nothing was changed.'); return; }
    const out = await save(async () => {
      await runAllOrNothing(store, async ops => {
        for (const [i, p] of unnumbered.entries()) await ops.update('people', p.id, { studentNumber: numbers[i] }, p.version);
      });
      await recordAudit(store, user, { action: 'update', collection: 'people', summary: `Gave student IDs to ${plural(numbers.length, 'person', 'people')} (${numbers[0]} to ${numbers[numbers.length - 1]}).` });
    }, `Gave student IDs to ${plural(numbers.length, 'person', 'people')}.`);
    if (out.ok) setNumbering(false);
  };

  const exportCsv = async () => {
    const rows = peopleExportRows(live, settings?.customFields ?? [], showContact, showEmail);
    const saved = await saveFile(datedFileName('schola-people'), toCsv(rows), CSV_TYPE, {
      done: `Exported ${plural(live.length, 'person', 'people')}.`,
      failed: 'This device cannot save files from here. Try Schola in a web browser or the desktop app.',
    });
    if (!saved) return;
    await recordAudit(store, user, {
      action: 'export', collection: 'people',
      summary: `Exported ${plural(live.length, 'person', 'people')} to CSV${showContact ? ' (with contact details)'
        : showEmail ? ' (with email addresses, without other contact details)' : ' (without contact details)'}.`,
    });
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
            {canExport && showContact && (
              <button type="button" className="btn-secondary" onClick={() => setLabels(true)} disabled={live.length === 0}>
                <Tags className="w-5 h-5" aria-hidden="true" />Address labels
              </button>
            )}
          </>
        }
      />

      {labels && <LabelsDialog people={live} found={matches} search={search} onClose={() => setLabels(false)} />}

      {canMerge && duplicateCount > 0 && (
        <Notice
          tone="warning"
          title={`${plural(duplicateCount, 'pair of records looks', 'pairs of records look')} like they could be the same person`}
          action={<button type="button" className="btn-secondary" onClick={onShowDuplicates}>Review possible duplicates</button>}
        >
          Nothing is merged automatically. Compare each pair and decide.
        </Notice>
      )}

      {unnumbered.length > 0 && (
        <Notice tone="info" title={`${plural(unnumbered.length, 'person has', 'people have')} no student ID`}
          action={<button type="button" className="btn-secondary" onClick={() => setNumbering(true)}>Give them student IDs</button>}>
          Schola can give each of them the next free one.
        </Notice>
      )}

      <div className="card space-y-4">
        <div className="relative max-w-xl">
          <TextField
            label="Search people"
            type="search"
            optional
            help={showContact ? `Type part of a name, a student ID, an email address, ${inside ? 'a building and unit, ' : ''}or some digits of a phone number.`
              : showEmail ? 'Type part of a name, a student ID or an email address.' : 'Type part of a name or a student ID.'}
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
        <TableBox className="card p-0">
          <table className="w-full min-w-[36rem]">
            <caption className="sr-only">People</caption>
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th scope="col" className="table-header">Name</th>
                {numbered && <th scope="col" className="table-header">Student ID</th>}
                {inside && <th scope="col" className="table-header">Building, unit</th>}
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
                  {numbered && <td className="table-cell text-base whitespace-nowrap">{p.studentNumber}</td>}
                  {inside && <td className="table-cell text-base">{homeInside(p)}</td>}
                  {showEmail && <td className="table-cell text-base [overflow-wrap:anywhere] min-w-[13rem]">{p.email}</td>}
                  {showContact && <td className="table-cell text-base whitespace-nowrap">{[p.phone, p.cellPhone].filter(Boolean).map((x, i) => <span key={i} className="block">{formatPhone(x!)}</span>)}</td>}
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
        </TableBox>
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
      {numbering && (
        <ConfirmDialog title={`Give student IDs to ${plural(unnumbered.length, 'person', 'people')}?`} confirmLabel="Give student IDs" onConfirm={giveNumbers} onCancel={() => setNumbering(false)}>
          <p>In the order of their names, starting with {nextStudentNumbers(pattern, people.data, 1)[0] ?? 'the first free one'}. IDs that people have already do not change.</p>
        </ConfirmDialog>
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
