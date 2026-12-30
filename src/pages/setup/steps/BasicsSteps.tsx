import { useState } from 'react';
import { CheckCircle2, ExternalLink, ListChecks, Wrench } from 'lucide-react';
import { describeError } from '../../../core/errors';
import type { StorageKind } from '../../../core/store';
import { formatShortDate } from '../../../core/schedule';
import { loadConnector } from '../../../storage/registry';
import { Notice, SelectField, TextField } from '../../../ui';
import { OrgProfileFields } from '../../admin/settings/OrgProfileFields';
import { timeZones } from '../../admin/settings/OtherFields';
import { RadioGroup, type RadioOption } from '../../admin/settings/fields';
import type { StepProps } from './types';

export const SUPABASE_GUIDE_URL = 'https://github.com/socrtwo/Schola/blob/main/docs/SUPABASE-SETUP.md';

// ── Step 1 ───────────────────────────────────────────────────────────────────

export function StartStep({ ctx, onWizard, onManual, busy, manualNote }: Pick<StepProps, 'ctx'> & {
  onWizard: () => void;
  onManual: () => void;
  busy: boolean;
  /** Extra line under the manual choice (e.g. an administrator account comes first). */
  manualNote?: string;
}) {
  const done = ctx.settings?.setupCompletedAt;
  return (
    <div className="space-y-5">
      {done && (
        <Notice title="Schola is already set up">
          Setup was finished on {formatShortDate(done.slice(0, 10))}. Running it again starts from your current
          settings. Terms, numbering series, offerings and people you already have are kept.
        </Notice>
      )}
      <p>Schola can ask you a few questions, one step at a time, or you can fill in the settings yourself.</p>
      <div className="grid gap-4">
        <button type="button" className="btn-xl-primary justify-start text-left py-4 h-auto" onClick={onWizard} disabled={busy}>
          <ListChecks className="w-7 h-7 shrink-0" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block">Guide me step by step</span>
            <span className="block text-base font-normal">Recommended. About ten short steps. You can go back at any time.</span>
          </span>
        </button>
        <button type="button" className="btn-xl-secondary justify-start text-left py-4 h-auto" onClick={onManual} disabled={busy}>
          <Wrench className="w-7 h-7 shrink-0" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block">I will set it up myself</span>
            <span className="block text-base font-normal">
              {busy ? 'Saving…' : 'Schola saves its standard settings and opens the Settings page.'}
              {manualNote ? ` ${manualNote}` : ''}
            </span>
          </span>
        </button>
      </div>
    </div>
  );
}

// ── Step 2 ───────────────────────────────────────────────────────────────────

const LATER: { kind: StorageKind; label: string }[] = [
  { kind: 'sqlite-file', label: 'A Schola database file' },
  { kind: 'google-sheets', label: 'Google Sheets' },
  { kind: 'mysql', label: 'MySQL or MariaDB' },
  { kind: 'postgres', label: 'PostgreSQL' },
  { kind: 'access', label: 'Microsoft Access' },
];

export function StorageStep({ draft, update, errors, ctx }: StepProps) {
  const current = ctx.store.kind;
  const locked = !ctx.canSwitchStorage;
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null);
  const set = (patch: Partial<typeof draft.storage>) => update(d => ({ ...d, storage: { ...d.storage, ...patch } }));

  const options: RadioOption<StorageKind>[] = [];
  if (current !== 'browser' && current !== 'supabase') {
    options.push({ value: current, label: `Keep using: ${ctx.store.label}`, description: 'Where Schola is keeping records right now.' });
  }
  options.push({
    value: 'browser',
    label: "This device's browser",
    description: 'Recommended for one person on one computer or tablet. Records stay in this browser on this device; make regular backups.',
    disabled: locked && current !== 'browser',
  });
  options.push({
    value: 'supabase',
    label: 'Supabase (online, several staff, public online registration)',
    description: (
      <>
        Records are kept in your own Supabase project on the internet. Several staff can work at once, and the public can
        register online from home. You need a Supabase project first:{' '}
        <a href={SUPABASE_GUIDE_URL} target="_blank" rel="noreferrer" className="underline text-blue-800 inline-flex items-center gap-1 min-h-[44px]">
          how to set up Supabase for Schola<ExternalLink className="w-4 h-4" aria-hidden="true" />{' '}<span className="sr-only">(opens in a new window)</span>
        </a>
      </>
    ),
    disabled: locked && current !== 'supabase',
  });
  for (const l of LATER) options.push({ value: l.kind, label: l.label, description: 'Coming in a later version of Schola.', disabled: true });

  const runTest = async () => {
    setTesting(true);
    setTest(null);
    try {
      const connector = await loadConnector('supabase');
      if (!connector.testConnection) {
        setTest({ ok: false, message: 'This version of Schola cannot check the connection in advance. It is checked when Schola restarts with Supabase.' });
      } else {
        setTest(await connector.testConnection({
          kind: 'supabase', supabase: { url: draft.storage.supabaseUrl.trim(), anonKey: draft.storage.supabaseKey.trim() }, chosenAt: new Date().toISOString(),
        }));
      }
    } catch (err) {
      setTest({ ok: false, message: describeError(err) });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-5">
      <p>You can move the records to another place later (Data &amp; storage). Nothing is ever deleted from the old place.</p>
      {locked && (
        <Notice tone="info">
          This school already has records or settings in {ctx.store.label}. To move them somewhere else, use Data &amp;
          storage; it copies everything and checks the copy.
        </Notice>
      )}
      <RadioGroup
        legend="Where should Schola keep the school's records?"
        name="storage"
        value={draft.storage.kind}
        onChange={kind => { set({ kind }); setTest(null); }}
        options={options}
        error={errors.kind}
      />
      {draft.storage.kind === 'supabase' && current !== 'supabase' && (
        <div className="border-2 border-gray-300 rounded-xl p-4 space-y-4">
          <TextField
            label="Project URL"
            help="In Supabase, open your project and choose Connect at the top. It looks like https://abcdefgh.supabase.co"
            value={draft.storage.supabaseUrl}
            onChange={e => { set({ supabaseUrl: e.target.value }); setTest(null); }}
            error={errors.url}
            autoComplete="off"
            spellCheck={false}
          />
          <TextField
            label="Publishable key"
            help="On the same page. It starts with sb_publishable_; older projects have an “anon public” key instead, which works too. It is safe to keep in Schola. Never paste a secret key or the service_role key here."
            value={draft.storage.supabaseKey}
            onChange={e => { set({ supabaseKey: e.target.value }); setTest(null); }}
            error={errors.anonKey}
            autoComplete="off"
            spellCheck={false}
          />
          <button type="button" className="btn-secondary" onClick={runTest} disabled={testing}>
            {testing ? 'Testing the connection…' : 'Test connection'}
          </button>
          {test && (
            <Notice tone={test.ok ? 'success' : 'danger'} title={test.ok ? 'Connected' : 'Not connected yet'}>
              {test.ok && <CheckCircle2 className="w-5 h-5 inline mr-1" aria-hidden="true" />}{test.message}
            </Notice>
          )}
          <p className="text-base text-gray-800">
            When you press Next, Schola saves this choice on this device and restarts with Supabase. Your answers so far
            are kept and the setup carries on there.
          </p>
        </div>
      )}
      {draft.storage.kind === 'browser' && current !== 'browser' && (
        <p className="text-base text-gray-800">
          When you press Next, Schola saves this choice on this device and restarts. Your answers so far are kept and the
          setup carries on.
        </p>
      )}
    </div>
  );
}

// ── Step 3 ───────────────────────────────────────────────────────────────────

export function ProfileStep({ draft, update, errors }: StepProps) {
  return (
    <div className="space-y-5">
      <p>Only the name is needed now. The rest is printed on forms and the catalog; you can add it later in Settings.</p>
      <OrgProfileFields value={draft.org} onChange={org => update({ org })} errors={errors} />
      <SelectField label="Time zone" help="Dates and times are shown in this time zone." value={draft.timezone}
        onChange={e => update({ timezone: e.target.value })}>
        {timeZones(draft.timezone).map(z => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
      </SelectField>
    </div>
  );
}
