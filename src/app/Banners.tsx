import { Link, useLocation } from 'react-router-dom';
import { AlertTriangle, Database, Globe, Info, Lock, Wrench } from 'lucide-react';
import { useState } from 'react';
import { useAuth, usePermission, useStore } from '../core/react';
import type { StorageConfig } from '../core/store';
import { saveStorageConfig } from '../storage/registry';
import { useBootInfo } from './BootContext';
import type { StorageNotice } from './bootstrap';
import { isLockOnly } from './localLock';
import { useSetupState } from './schoolStatus';

const NOT_KEPT_REASON: Record<Extract<StorageNotice, { kind: 'not-kept' }>['reason'], string> = {
  chosen: "You are trying Schola out. Everything disappears when you close or reload this page.",
  'no-indexeddb': 'This browser is not letting Schola store data (for example in a private or incognito window, or ' +
    'when site data is blocked), so everything disappears when you close or reload this page. To keep your work, ' +
    'open Schola in a normal window, or allow this site to store data.',
  'browser-unavailable': 'Keeping data in this browser is not available in this version of Schola yet, so everything ' +
    'disappears when you close or reload this page.',
  'browser-failed': "This browser refused to open Schola's storage, so everything disappears when you close or " +
    'reload this page. Try closing other Schola windows, leaving private browsing, or freeing some space on this device.',
};

/**
 * Where the data is (or is not) kept, when that needs saying. Shown on every
 * page, public and editors', so nobody believes their work is saved when it is not.
 */
export function StorageBanner() {
  const info = useBootInfo();
  const notice = info?.notice;
  if (!notice) return null;
  if (notice.kind === 'not-kept') {
    return (
      <section aria-label="Storage warning" className="bg-red-700 text-white px-4 py-3 print:hidden">
        <p className="flex items-start gap-2 text-lg font-bold">
          <AlertTriangle className="w-6 h-6 shrink-0 mt-0.5" aria-hidden="true" />
          Nothing you enter will be kept.
        </p>
        <p className="text-base mt-1 max-w-4xl">{NOT_KEPT_REASON[notice.reason]}</p>
        {notice.detail && (
          <details className="text-sm mt-1">
            <summary className="cursor-pointer underline min-h-[44px] inline-flex items-center">Technical details</summary>
            <pre className="whitespace-pre-wrap break-words">{notice.detail}</pre>
          </details>
        )}
      </section>
    );
  }
  if (notice.kind === 'demo') return <DemoNotice />;
  if (notice.kind === 'site-online') return <SiteOnlineNotice site={notice.site} />;
  return (
    <section aria-label="Storage notice" className="bg-amber-100 border-b border-amber-400 text-amber-950 px-4 py-3 print:hidden">
      <p className="flex items-start gap-2 text-base font-semibold">
        <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
        Using this device's browser storage, because {notice.fromTitle} could not be reached.
      </p>
      <p className="text-base mt-1 max-w-4xl">
        You see only what is kept in this browser on this device. Changes made here do not reach {notice.fromTitle}.
        Your {notice.fromTitle} settings are still saved.
      </p>
      <button type="button" className="btn-secondary mt-2" onClick={() => globalThis.location?.reload()}>
        Try {notice.fromTitle} again
      </button>
    </section>
  );
}

function DemoNotice() {
  const { pathname } = useLocation();
  const registering = pathname === '/register';
  const staff = pathname.startsWith('/admin');
  return (
    <section aria-label="Demonstration" className="bg-amber-100 border-b border-amber-400 text-amber-950 px-4 pt-1 sm:py-1 text-base print:hidden">
      <p className="max-w-6xl mx-auto flex flex-wrap items-center gap-x-4">
        <span><strong>Demonstration.</strong> {registering
          ? 'To try it, choose Birch Hall and unit 101: a made-up person. Nothing is kept or sent.'
          : 'Everybody here is made up. Nothing is kept or sent.'}</span>
        <Link to={staff ? '/' : '/admin'} className="font-semibold underline min-h-[44px] inline-flex items-center">{staff ? 'See the website' : 'Staff screens'}</Link>
        {/* The same address without "?demo": what this device really shows. */}
        <a href={`${globalThis.location?.pathname ?? ''}#/`} className="underline min-h-[44px] inline-flex items-center">Close<span className="max-sm:sr-only">&nbsp;the demonstration</span></a>
      </p>
    </section>
  );
}

/** This website's school is online, but this browser holds records of its own: say so, and let the person choose. */
function SiteOnlineNotice({ site }: { site: StorageConfig }) {
  const [refused, setRefused] = useState(false);
  const open = () => {
    if (saveStorageConfig(site)) globalThis.location?.reload();
    else setRefused(true);
  };
  return (
    <section aria-label="Storage notice" className="bg-blue-50 border-b border-blue-300 text-blue-950 px-4 py-3 print:hidden">
      <p className="flex items-start gap-2 text-base font-semibold">
        <Globe className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
        This website's school is online. You are looking at records kept in this browser instead.
      </p>
      <p className="text-base mt-1 max-w-4xl">
        Opening the online school does not delete the records in this browser, but Schola then stops showing them here. If
        you still need them, first download a backup under Data &amp; storage.
      </p>
      <button type="button" className="btn-secondary mt-2" onClick={open}>Open the online school</button>
      {refused && (
        <p role="alert" className="text-base mt-2 font-semibold">
          This browser did not keep the choice, so nothing was changed. Allow this site to store data, then try again.
        </p>
      )}
    </section>
  );
}

/** "Sign-in on this device is a lock, not security", whenever a local lock guards the editors' screens. */
export function LockBanner() {
  const { auth } = useAuth();
  if (!isLockOnly(auth)) return null;
  return (
    <div className="bg-blue-50 border-b border-blue-200 text-blue-950 px-4 py-2 text-base print:hidden">
      <details>
        <summary className="cursor-pointer min-h-[44px] flex items-center gap-2 font-semibold">
          <Lock className="w-5 h-5 shrink-0" aria-hidden="true" />
          Sign-in on this device is a lock, not security.
        </summary>
        <p className="pb-2 max-w-4xl">
          It keeps casual visitors out of the editors' screens, but anyone who can use this device (or a copy of
          its data or backups) can still read the school's records. For real accounts with enforced permissions,
          keep the school's data in Supabase (Data &amp; storage).
        </p>
      </details>
    </div>
  );
}

/** Offers setup to administrators while the school is not set up. */
export function SetupBanner() {
  const setup = useSetupState();
  const canSetUp = usePermission('settings.manage');
  if (setup.loading || setup.complete || setup.error) return null;
  return (
    <div className="px-4 pt-4 md:px-8 print:hidden">
      <div className="border rounded-xl px-4 py-3 text-base bg-amber-50 border-amber-400 text-amber-950 flex flex-col sm:flex-row sm:items-center gap-3">
        <p className="flex items-start gap-2 flex-1">
          <Wrench className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>This school hasn't finished setting up yet.</strong>{' '}
            {canSetUp
              ? 'Set the school\'s name, terms and registration rules before you start.'
              : 'An administrator needs to finish setting up Schola.'}
          </span>
        </p>
        {canSetUp && <Link className="btn-primary" to="/setup">Finish setting up</Link>}
      </div>
    </div>
  );
}

/** Where the data is kept, in plain words, with a link to Data & storage when allowed. */
export function StorageIndicator({ onNavigate }: { onNavigate?: () => void }) {
  const store = useStore();
  const info = useBootInfo();
  const canSee = usePermission('data.export');
  const label = info?.title ?? store.label;
  const notKept = info?.notice?.kind === 'not-kept' || store.kind === 'memory';
  return (
    <div className="text-sm text-blue-100">
      <p className="flex items-start gap-2">
        {notKept
          ? <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" aria-hidden="true" />
          : <Database className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />}
        <span>
          <span className="block font-semibold text-white">Data kept in:</span>
          {notKept ? 'Nowhere: temporary memory only' : label}
        </span>
      </p>
      {canSee && (
        <Link to="/admin/data" onClick={onNavigate}
          className="inline-flex items-center min-h-[44px] underline text-white rounded focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70">
          Data &amp; storage
        </Link>
      )}
      {store.kind === 'browser' && !notKept && (
        <p className="flex items-start gap-2 mt-1">
          <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          Only on this device; make regular backups.
        </p>
      )}
    </div>
  );
}
