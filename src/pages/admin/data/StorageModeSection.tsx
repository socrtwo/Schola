/** Where the data is kept now, what that mode can and cannot do, and whether the browser will keep it. */
import { useCallback, useEffect, useState } from 'react';
import { Check, HardDrive, Minus } from 'lucide-react';
import type { StoreCapabilities, StoreHealth } from '../../../core/store';
import { useAuth, usePermission, useStore } from '../../../core/react';
import { Notice, useToast } from '../../../ui';
import { Section } from './shared';

interface Line { ok: boolean; text: string }

/** The mode's capabilities as plain sentences, each marked as something it can or cannot do. */
export function capabilityLines(c: StoreCapabilities, authEnforced: boolean): Line[] {
  return [
    c.multiUser
      ? { ok: true, text: 'Several people can work with the same data at the same time, from different devices.' }
      : { ok: false, text: 'Only this device sees this data. Other computers and phones do not share it.' },
    authEnforced && c.enforcesPermissions
      ? { ok: true, text: 'A server checks what each signed-in person is allowed to see and change.' }
      : { ok: false, text: 'Sign-in on this device is a lock, not security: anyone who can use this device, or copy its files, can read the data. Roles only hide buttons.' },
    c.publicRegistration
      ? { ok: true, text: 'The public can register online from their own devices.' }
      : { ok: false, text: 'The public cannot register online from their own devices in this mode; staff enter registrations here.' },
    c.scheduledJobs
      ? { ok: true, text: 'Scheduled tasks, such as the weekly email, run even when Schola is closed.' }
      : { ok: false, text: 'Scheduled tasks, such as the weekly email, only happen when someone opens Schola and sends them.' },
    c.realtime
      ? { ok: true, text: 'Changes made on other devices appear without reloading.' }
      : { ok: false, text: 'Changes made elsewhere do not appear by themselves.' },
    c.attachments
      ? { ok: true, text: 'Pictures and files can be kept with the data.' }
      : { ok: false, text: 'Pictures and files cannot be kept in this mode.' },
    c.offline
      ? { ok: true, text: 'Works without an internet connection.' }
      : { ok: false, text: 'Needs an internet connection.' },
  ];
}

type Persisted = 'yes' | 'no' | 'unknown';

function storageManager(): StorageManager | undefined {
  try {
    return typeof navigator !== 'undefined' ? navigator.storage : undefined;
  } catch {
    return undefined;
  }
}

export function StorageModeSection() {
  const store = useStore();
  const { auth } = useAuth();
  const canManage = usePermission('storage.manage');
  const toast = useToast();
  const [health, setHealth] = useState<StoreHealth | null>(null);
  const [persisted, setPersisted] = useState<Persisted>('unknown');
  const [asking, setAsking] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setHealth(await store.health());
    } catch {
      setHealth({ ok: false, detail: 'Schola could not check the storage just now.' });
    }
    const sm = storageManager();
    if (store.kind === 'browser' && sm?.persisted) {
      try { setPersisted((await sm.persisted()) ? 'yes' : 'no'); } catch { setPersisted('unknown'); }
    }
  }, [store]);

  useEffect(() => { void refresh(); }, [refresh]);

  const askToKeep = async () => {
    const sm = storageManager();
    if (!sm?.persist) return;
    setAsking(true);
    try {
      const granted = await sm.persist();
      setPersisted(granted ? 'yes' : 'no');
      if (granted) toast.success('The browser agreed to keep Schola\u2019s data until you remove it.');
      else toast.info('The browser did not agree. It may clear the data if the device runs low on space, so keep downloading backups.');
      await refresh();
    } catch {
      toast.info('This browser does not offer that choice. Keep downloading backups.');
    } finally {
      setAsking(false);
    }
  };

  const lines = capabilityLines(store.capabilities, auth.enforced);
  return (
    <Section id="data-mode" icon={<HardDrive className="w-6 h-6" />} title="Where your data is kept">
      <p className="text-lg">
        Schola keeps its data in: <strong>{store.label}</strong>
      </p>
      {store.kind === 'memory' && (
        <Notice tone="warning" title="Nothing is being saved">
          Everything disappears when Schola is closed. Choose where to keep the data under “Move the data somewhere else” below.
        </Notice>
      )}
      <ul className="space-y-2" aria-label="What this storage mode can do">
        {lines.map(l => (
          <li key={l.text} className="flex items-start gap-3 text-base">
            {l.ok
              ? <Check className="w-5 h-5 mt-0.5 shrink-0 text-green-700" aria-hidden="true" />
              : <Minus className="w-5 h-5 mt-0.5 shrink-0 text-gray-600" aria-hidden="true" />}
            <span><span className="sr-only">{l.ok ? 'Yes: ' : 'No: '}</span>{l.text}</span>
          </li>
        ))}
      </ul>
      {auth.notice && <p className="text-base text-gray-700">{auth.notice}</p>}
      {health && (
        <Notice tone={health.ok ? 'info' : 'danger'} title={health.ok ? 'Storage is working' : 'There is a problem with the storage'}>
          {health.detail ?? (health.ok ? 'No problems found.' : 'Schola could not reach its data.')}
        </Notice>
      )}
      {store.kind === 'browser' && persisted === 'no' && canManage && storageManager()?.persist && (
        <div>
          <button type="button" className="btn-secondary" onClick={askToKeep} disabled={asking}>
            Ask the browser to keep Schola’s data
          </button>
          <p className="field-help mt-1">Some browsers ask you first. If they agree, they will not clear the data to free up space.</p>
        </div>
      )}
    </Section>
  );
}
