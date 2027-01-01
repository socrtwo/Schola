/**
 * Settings (#/admin/settings, permission settings.manage).
 *
 * One form over the settings record, split into tabs. Every tab stays in
 * place while another is shown, so nothing typed is lost by switching tabs;
 * "Save settings" saves all changed sections at once, passing the version the
 * form started from. Custom fields and policy pages are lists edited in
 * dialogs and saved one change at a time.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { RefreshCw, Save, Wand2 } from 'lucide-react';
import { recordAudit } from '../../core/audit';
import { directoryRules, validateDirectory } from '../../core/directory';
import type { Settings as SettingsRecord } from '../../core/model';
import { SETTINGS_ID } from '../../core/model';
import { useAuth, usePermission, useQuery, useSettings, useStore } from '../../core/react';
import {
  validateCategories, validateCommunications, validateMembership, validateOfferingKinds, validateOrg,
  validateRegistrationRules, type FieldErrors,
} from '../../core/settingsRules';
import { TERM_SYSTEMS, termSystemLabel } from '../../core/termTemplates';
import { termsByTime } from '../../core/termOrder';
import {
  ConfirmDialog, Notice, PageHeader, pictureDraft, PictureField, saveWithPicture, SelectField, TabPanel, Tabs, useToast, type TabDef,
} from '../../ui';
import { clearWizardProgress } from '../setup/wizardDraft';
import { CustomFieldsEditor } from './settings/CustomFieldsEditor';
import { EmailFields } from './settings/EmailFields';
import { SendingPanel } from './settings/SendingPanel';
import { DirectoryFields } from './settings/DirectoryFields';
import { ErrorSummary, RadioGroup } from './settings/fields';
import { KindsCategoriesEditor } from './settings/KindsCategoriesEditor';
import { OrgProfileFields } from './settings/OrgProfileFields';
import { MembershipFields, TimeAndWeekFields } from './settings/OtherFields';
import { PoliciesEditor } from './settings/PoliciesEditor';
import { RegistrationRulesFields } from './settings/RegistrationRulesFields';
import { useSaveWithConflict } from './settings/saving';

type TabId = 'profile' | 'terms' | 'registration' | 'directory' | 'kinds' | 'fields' | 'policies' | 'membership' | 'communications' | 'setup';

const TABS: TabDef<TabId>[] = [
  { id: 'profile', label: 'School profile' },
  { id: 'terms', label: 'Terms' },
  { id: 'registration', label: 'Registration' },
  { id: 'directory', label: 'Registration list' },
  { id: 'kinds', label: 'Kinds & subjects' },
  { id: 'fields', label: 'Extra fields' },
  { id: 'policies', label: 'Policy pages' },
  { id: 'membership', label: 'Membership' },
  { id: 'communications', label: 'Email' },
  { id: 'setup', label: 'Run setup again' },
];

/** The fields saved by "Save settings", the tab each is on, and its name in messages and the audit trail. */
const SECTIONS = [
  { key: 'org', tab: 'profile', label: 'school profile' },
  { key: 'timezone', tab: 'profile', label: 'time zone' },
  { key: 'weekStartsOn', tab: 'profile', label: 'first day of the week' },
  { key: 'termSystem', tab: 'terms', label: 'term system' },
  { key: 'currentTermId', tab: 'terms', label: 'current term' },
  { key: 'registration', tab: 'registration', label: 'registration rules' },
  { key: 'directory', tab: 'directory', label: 'registration list' },
  { key: 'offeringKinds', tab: 'kinds', label: 'kinds of offering' },
  { key: 'categories', tab: 'kinds', label: 'subjects' },
  { key: 'membership', tab: 'membership', label: 'membership' },
  { key: 'communications', tab: 'communications', label: 'email' },
] as const satisfies readonly { key: keyof SettingsRecord; tab: TabId; label: string }[];

type SectionKey = typeof SECTIONS[number]['key'];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function changedSections(draft: SettingsRecord, base: SettingsRecord) {
  return SECTIONS.filter(s => !same(draft[s.key], base[s.key]));
}

/** Problems keyed "<section>.<field>". */
function validateAll(d: SettingsRecord): FieldErrors {
  const out: FieldErrors = {};
  const add = (section: string, e: FieldErrors) => { for (const [k, v] of Object.entries(e)) out[`${section}.${k}`] = v; };
  add('org', validateOrg(d.org));
  add('registration', validateRegistrationRules(d.registration, d.termSystem));
  if (d.directory) add('directory', validateDirectory(d.directory, d.offeringKinds));
  add('kinds', validateOfferingKinds(d.offeringKinds));
  add('categories', validateCategories(d.categories));
  add('membership', validateMembership(d.membership));
  add('communications', validateCommunications(d.communications));
  return out;
}

const TAB_OF_SECTION: Record<string, TabId> = {
  org: 'profile', registration: 'registration', directory: 'directory', kinds: 'kinds', categories: 'kinds', membership: 'membership', communications: 'communications',
};

function sub(errors: FieldErrors, section: string): FieldErrors {
  const out: FieldErrors = {};
  for (const [k, v] of Object.entries(errors)) if (k.startsWith(`${section}.`)) out[k.slice(section.length + 1)] = v;
  return out;
}

export default function Settings() {
  const canManage = usePermission('settings.manage');
  const q = useSettings();
  if (!canManage) {
    return (
      <div className="space-y-6">
        <PageHeader title="Settings" />
        <Notice tone="warning" title="Not available to your account">Only an administrator can change the settings.</Notice>
      </div>
    );
  }
  if (q.loading) return <p className="text-base text-gray-700" role="status">Loading the settings…</p>;
  if (!q.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Settings" />
        {q.error ? (
          <Notice tone="danger" title="Could not load the settings" action={<button type="button" className="btn-secondary" onClick={q.refresh}>Try again</button>}>
            {q.error}
          </Notice>
        ) : (
          <Notice tone="warning" title="Schola has not been set up yet">
            <Link to="/setup" className="underline font-semibold">Run the setup</Link> to create the settings.
          </Notice>
        )}
      </div>
    );
  }
  return <SettingsEditor latest={q.data} />;
}

function SettingsEditor({ latest }: { latest: SettingsRecord }) {
  const store = useStore();
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const saveWith = useSaveWithConflict();
  const termsQ = useQuery('terms');
  const [base, setBase] = useState<SettingsRecord>(latest);
  const [draft, setDraft] = useState<SettingsRecord>(latest);
  const [formKey, setFormKey] = useState(0);
  // Other screens lead to one of the tabs (?tab=communications).
  const [params] = useSearchParams();
  const [tab, setTab] = useState<TabId>(() => TABS.find(t => t.id === params.get('tab'))?.id ?? 'profile');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [confirmRerun, setConfirmRerun] = useState(false);

  const changes = useMemo(() => changedSections(draft, base), [draft, base]);
  const [logo, setLogo] = useState(() => pictureDraft({ attachmentId: latest.org.logoAttachmentId ?? undefined }));
  const [preparing, setPreparing] = useState(false);
  const newLogo = !!logo.file || logo.attachmentId !== (base.org.logoAttachmentId ?? null);
  const dirty = changes.length > 0 || newLogo;

  // Someone else saved and this form has nothing unsaved: show their version.
  useEffect(() => {
    if (latest.version !== base.version && !dirty && !busy) {
      setBase(latest);
      setDraft(latest);
      setLogo(pictureDraft({ attachmentId: latest.org.logoAttachmentId ?? undefined }));
      setFormKey(k => k + 1);
    }
  }, [latest, base.version, dirty, busy]);

  const set = <K extends SectionKey>(key: K, value: SettingsRecord[K]) => setDraft(d => ({ ...d, [key]: value }));

  const reload = async () => {
    const fresh = await store.collection('settings').get(SETTINGS_ID);
    if (fresh) {
      setBase(fresh);
      setDraft(fresh);
      setLogo(pictureDraft({ attachmentId: fresh.org.logoAttachmentId ?? undefined }));
      setFormKey(k => k + 1);
    }
    setConflict(false);
    setErrors({});
  };

  const saveAll = async () => {
    if (!dirty) { toast.info('There are no changes to save.'); return; }
    const e = validateAll(draft);
    setErrors(e);
    const firstBad = Object.keys(e)[0];
    if (firstBad) { setTab(TAB_OF_SECTION[firstBad.split('.')[0]] ?? tab); return; }
    const patch: Partial<SettingsRecord> = {};
    for (const s of changes) (patch as Record<string, unknown>)[s.key] = draft[s.key];
    setBusy(true);
    const r = await saveWith(
      () => (newLogo
        ? saveWithPicture(store, logo, { purpose: 'logo' }, base.org.logoAttachmentId, at => store.collection('settings')
          .update(SETTINGS_ID, { ...patch, org: { ...draft.org, logoAttachmentId: at.attachmentId } }, { expectedVersion: base.version }))
        : store.collection('settings').update(SETTINGS_ID, patch, { expectedVersion: base.version })),
      'Settings saved.',
    );
    setBusy(false);
    setConflict(r.conflict);
    if (r.ok && r.value) {
      setBase(r.value);
      setDraft(r.value);
      setLogo(pictureDraft({ attachmentId: r.value.org.logoAttachmentId ?? undefined }));
      await recordAudit(store, user, {
        action: 'settings', collection: 'settings', recordId: SETTINGS_ID,
        summary: `Changed settings: ${[...changes.map(s => s.label as string), ...(newLogo ? ['logo'] : [])].join(', ')}`,
      });
    }
  };

  /** Saves one list (custom fields or policies) at once, keeping unsaved changes elsewhere on the page. */
  const saveList = <K extends 'customFields' | 'policies'>(key: K) => async (next: SettingsRecord[K], summary: string) => {
    const r = await saveWith(
      () => store.collection('settings').update(SETTINGS_ID, { [key]: next } as Partial<SettingsRecord>, { expectedVersion: base.version }),
      'Saved.',
    );
    setConflict(r.conflict);
    if (!r.ok || !r.value) return false;
    const saved = r.value;
    setBase(saved);
    setDraft(d => ({ ...d, [key]: saved[key], version: saved.version, updatedAt: saved.updatedAt }));
    await recordAudit(store, user, { action: 'settings', collection: 'settings', recordId: SETTINGS_ID, summary });
    return true;
  };

  const runSetupAgain = () => {
    clearWizardProgress();
    navigate('/setup');
  };

  const terms = termsByTime(termsQ.data.filter(t => t.status !== 'archived' || t.id === draft.currentTermId));
  const errorList = Object.values(errors);
  const listTab = tab === 'fields' || tab === 'policies' || tab === 'setup';

  const panel = (id: TabId, content: ReactNode) => (
    <div hidden={tab !== id}>
      <TabPanel idBase="settings" id={id}>
        <div className="card space-y-6 mt-4">{content}</div>
      </TabPanel>
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Your school's details and how Schola works for it." />
      {conflict && (
        <Notice
          tone="danger"
          title="Someone else changed the settings"
          action={<button type="button" className="btn-secondary" onClick={reload}><RefreshCw className="w-5 h-5" aria-hidden="true" /> Reload the settings</button>}
        >
          Nothing was saved. Your changes are still on the screen. Reload to see the other changes (what you typed here
          is then lost), and make your changes again.
        </Notice>
      )}
      <ErrorSummary errors={errorList} />
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Settings sections" idBase="settings" />

      <div key={formKey}>
        {panel('profile', (
          <>
            <OrgProfileFields value={draft.org} onChange={org => set('org', org)} errors={sub(errors, 'org')} />
            <PictureField label="Logo" draft={logo} onChange={setLogo} busy={setPreparing} filesOnly
              help="Printed in the catalog and on posters, and shown on the public website." />
            <TimeAndWeekFields
              timezone={draft.timezone}
              weekStartsOn={draft.weekStartsOn}
              onTimezone={tz => set('timezone', tz)}
              onWeekStartsOn={d => set('weekStartsOn', d)}
            />
          </>
        ))}
        {panel('terms', (
          <>
            <RadioGroup
              legend="How is your school year divided?"
              name="termSystem"
              value={draft.termSystem}
              onChange={v => set('termSystem', v)}
              options={TERM_SYSTEMS.map(s => ({ value: s.id, label: s.label, description: s.description }))}
              help="Changing this does not change the terms you already have; it decides what Add next term suggests."
            />
            {draft.termSystem === 'none' && draft.registration.deadlineMode === 'term' && (
              <Notice tone="warning">Your registration deadlines come from terms. Choose another deadline option on the Registration tab.</Notice>
            )}
            <SelectField
              label="Current term"
              help="Screens show the current term first."
              value={draft.currentTermId ?? ''}
              onChange={e => set('currentTermId', e.target.value || null)}
            >
              <option value="">No current term</option>
              {terms.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </SelectField>
            <p className="text-base text-gray-800">
              Add, change or archive terms, and set up offering numbers, on the{' '}
              <Link to="/admin/terms" className="underline text-blue-800 font-semibold">Terms &amp; numbering</Link> page.
            </p>
          </>
        ))}
        {panel('registration', (
          <RegistrationRulesFields value={draft.registration} onChange={r => set('registration', r)} termSystem={draft.termSystem}
            errors={sub(errors, 'registration')} />
        ))}
        {panel('directory', (
          <DirectoryFields value={directoryRules(draft)} onChange={d => set('directory', d)} kinds={draft.offeringKinds} errors={sub(errors, 'directory')} />
        ))}
        {panel('kinds', (
          <KindsCategoriesEditor
            kinds={draft.offeringKinds}
            categories={draft.categories}
            onKinds={k => set('offeringKinds', k)}
            onCategories={c => set('categories', c)}
            kindErrors={sub(errors, 'kinds')}
            categoryErrors={sub(errors, 'categories')}
          />
        ))}
        {panel('fields', <CustomFieldsEditor fields={draft.customFields} onSave={saveList('customFields')} />)}
        {panel('policies', <PoliciesEditor policies={draft.policies} onSave={saveList('policies')} />)}
        {panel('membership', <MembershipFields value={draft.membership} onChange={m => set('membership', m)} errors={sub(errors, 'membership')} />)}
        {panel('communications', (
          <>
            <SendingPanel settings={base} unsaved={changes.some(c => c.key === 'communications' || c.key === 'org' || c.key === 'timezone')} />
            <EmailFields value={draft.communications} onChange={c => set('communications', c)} errors={sub(errors, 'communications')} />
          </>
        ))}
        {panel('setup', (
          <>
            <p className="text-base text-gray-800">
              The setup asks its questions again, one step at a time, starting from your current settings
              ({termSystemLabel(draft.termSystem)}). Terms, numbering series, offerings and people you already have are
              kept. {base.setupMode === 'manual' ? 'Schola was set up by hand.' : base.setupMode === 'wizard' ? 'Schola was set up with the guided setup.' : ''}
            </p>
            <button type="button" className="btn-primary" onClick={() => (dirty ? setConfirmRerun(true) : runSetupAgain())}>
              <Wand2 className="w-5 h-5" aria-hidden="true" /> Run setup again
            </button>
          </>
        ))}
      </div>

      {(!listTab || dirty) && (
        <div className="sticky bottom-0 bg-gray-50/95 border-t border-gray-300 py-3 flex flex-wrap items-center gap-3 print:hidden">
          <button type="button" className="btn-primary" onClick={saveAll} disabled={busy || preparing}>
            <Save className="w-5 h-5" aria-hidden="true" /> {busy ? 'Saving…' : 'Save settings'}
          </button>
          <p className="text-base text-gray-800" aria-live="polite">
            {dirty ? `Not saved yet: ${[...changes.map(s => s.label as string), ...(newLogo ? ['logo'] : [])].join(', ')}.` : 'All changes are saved.'}
          </p>
        </div>
      )}
      {listTab && !dirty && tab !== 'setup' && (
        <p className="text-base text-gray-700">Changes on this tab are saved as soon as you make them.</p>
      )}

      {confirmRerun && (
        <ConfirmDialog
          title="Leave without saving?"
          confirmLabel="Leave and run the setup"
          onCancel={() => setConfirmRerun(false)}
          onConfirm={runSetupAgain}
        >
          <p>You have changes that are not saved: {changes.map(s => s.label).join(', ')}. They will be lost.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
