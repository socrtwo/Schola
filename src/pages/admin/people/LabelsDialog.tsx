/** Address labels for letters and catalogs, as a PDF for the usual sheets of 30. */
import { useMemo, useState } from 'react';
import { recordAudit } from '../../../core/audit';
import { ADDRESS_SHEET, addressLabels, sheetsNeeded } from '../../../core/labels';
import type { Person } from '../../../core/model';
import { personName } from '../../../core/people';
import { useAuth, usePermission, useQuery, useSettings, useStore } from '../../../core/react';
import { localISODate } from '../../../core/text';
import { CheckboxField, Modal, Notice, SelectField, TextField, useToast } from '../../../ui';
import { PDF_TYPE, useSaveFile } from '../../../ui/download';
import { defaultTermId } from '../offerings/shared';
import { plural } from './shared';

type Who = 'all' | 'found' | 'term';
const PER_SHEET = ADDRESS_SHEET.across * ADDRESS_SHEET.down;
const FAILED = 'The labels could not be made. Nothing was saved. Reload the page and try again.';

export function LabelsDialog({ people, found, search, onClose }: { people: readonly Person[]; found: readonly Person[]; search: string; onClose: () => void }) {
  const store = useStore();
  const { user } = useAuth();
  const toast = useToast();
  const saveFile = useSaveFile();
  const settings = useSettings();
  const canPlaces = usePermission('registrations.view');
  const terms = useQuery('terms');
  const offerings = useQuery('offerings');
  const places = useQuery('enrollments', { where: { status: 'enrolled' } });
  const [who, setWho] = useState<Who>(search.trim() ? 'found' : 'all');
  const [mailOnly, setMailOnly] = useState(true);
  const [together, setTogether] = useState(true);
  const [first, setFirst] = useState('1');
  const [busy, setBusy] = useState(false);

  const termId = defaultTermId(settings.data, terms.data);
  const term = terms.data.find(t => t.id === termId) ?? null;
  const group = useMemo(() => {
    if (who === 'found') return found;
    if (who === 'all') return people;
    const inTerm = new Set(offerings.data.filter(o => o.termId === termId && o.status !== 'cancelled').map(o => o.id));
    const holders = new Set(places.data.filter(e => inTerm.has(e.offeringId)).map(e => e.personId));
    return people.filter(p => holders.has(p.id));
  }, [who, found, people, offerings.data, places.data, termId]);
  const wanted = useMemo(() => group.filter(p => !mailOnly || p.contactPrefs?.mail !== false), [group, mailOnly]);
  const { labels, without } = useMemo(() => addressLabels(wanted, together), [wanted, together]);
  const start = Math.floor(Number(first));
  const startOk = start >= 1 && start <= PER_SHEET;
  const loading = who === 'term' && (offerings.loading || places.loading || terms.loading);
  const error = who === 'term' ? offerings.error ?? places.error ?? terms.error : null;

  const make = async () => {
    setBusy(true);
    try {
      const { addressLabelsPdf } = await import('../../../files/labels');
      if (await saveFile(`address-labels-${localISODate()}.pdf`, addressLabelsPdf(labels, start - 1), PDF_TYPE, { failed: FAILED })) {
        await recordAudit(store, user, { action: 'export', collection: 'people', summary: `Made address labels for ${plural(wanted.length - without.length, 'person', 'people')} (with their addresses).` });
        onClose();
        return;
      }
    } catch {
      toast.error(FAILED);
    }
    setBusy(false);
  };

  return (
    <Modal title="Address labels" onClose={onClose} dismissible={!busy} footer={(
      <>
        <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="btn-primary" onClick={() => void make()} disabled={busy || loading || !!error || !labels.length || !startOk}>{busy ? 'Preparing…' : 'Make the PDF'}</button>
      </>
    )}>
      <div className="space-y-4">
        <SelectField label="For whom" value={who} onChange={e => setWho(e.target.value as Who)}>
          <option value="all">Everybody in the list</option>
          {search.trim() && <option value="found">The people found with “{search.trim()}”</option>}
          {canPlaces && term && <option value="term">People with a place in {term.name}</option>}
        </SelectField>
        <CheckboxField label="Leave out people who do not want letters" checked={mailOnly} onChange={e => setMailOnly(e.target.checked)} />
        <CheckboxField label="One label for people at the same address" checked={together} onChange={e => setTogether(e.target.checked)} />
        <TextField label="First free label on the sheet" type="number" min={1} max={PER_SHEET} inputMode="numeric" value={first} onChange={e => setFirst(e.target.value)}
          help="1 is a new sheet. Labels are counted from left to right, row by row." error={startOk ? undefined : `Enter a number from 1 to ${PER_SHEET}.`} />
        {error ? <Notice tone="danger" title="The people could not be loaded.">{error}</Notice> : (
          <p role="status" className="text-base font-semibold text-gray-900">
            {loading ? 'Counting…' : `${plural(labels.length, 'label', 'labels')} on ${plural(sheetsNeeded(labels.length, ADDRESS_SHEET, startOk && labels.length ? start - 1 : 0), 'sheet', 'sheets')}.`}
          </p>
        )}
        {!loading && without.length > 0 && (
          <details>
            <summary className="cursor-pointer text-base text-gray-900 min-h-[44px] flex items-center">{plural(without.length, 'person has', 'people have')} no complete address and {without.length === 1 ? 'is' : 'are'} left out</summary>
            <ul className="list-disc pl-6 text-base max-h-48 overflow-y-auto">{without.map(p => <li key={p.id}>{personName(p)}</li>)}</ul>
          </details>
        )}
        <Notice>For sheets of 30 labels, 1 by 2⅝ inches (Avery 5160 and others like it). Print at 100%, without “Fit to page”, and try it on plain paper first.</Notice>
      </div>
    </Modal>
  );
}
