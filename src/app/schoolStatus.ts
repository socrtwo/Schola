/**
 * Is the school set up, and what is it called? The editors' screens read the
 * settings record. The public pages do too, except where a server enforces
 * permissions (Supabase) and the public may not read settings: there they
 * ask the public registration API.
 */
import { useCallback, useEffect, useState } from 'react';
import { DomainError, describeError } from '../core/errors';
import { usePublicApi, useSettings, useStore } from '../core/react';

export type SchoolStatus =
  | { state: 'loading'; name: null }
  | { state: 'ready'; name: string; /** For small screens. */ shortName: string | null; logoKey: string | null }
  | { state: 'not-set-up'; name: string | null }
  | { state: 'error'; name: null; message: string; retry: () => void };

/** For the editors' screens: settings missing or setupCompletedAt null = not set up. */
export function useSetupState(): { loading: boolean; complete: boolean; name: string | null; error: string | null } {
  const { data, loading, error } = useSettings();
  return {
    loading,
    complete: !!data && !!data.setupCompletedAt,
    name: data?.org?.name?.trim() || null,
    error,
  };
}

export function usePublicSchool(): SchoolStatus {
  const store = useStore();
  const api = usePublicApi();
  const settings = useSettings();
  const askApi = store.capabilities.enforcesPermissions && !!api && !settings.loading && !settings.data;
  const [fromApi, setFromApi] = useState<
    { state: 'loading' } | { state: 'ready'; name: string; shortName: string | null; logoKey: string | null } | { state: 'not-set-up' } | { state: 'error'; message: string }
  >({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => { setAttempt(a => a + 1); settings.refresh(); }, [settings.refresh]);

  // Where the settings can be read, only the file behind the logo is still to be found.
  const logoId = settings.data?.org?.logoAttachmentId ?? null;
  const [logoKey, setLogoKey] = useState<string | null>(null);
  useEffect(() => {
    if (!logoId || !api) { setLogoKey(null); return; }
    let live = true;
    api.schoolInfo().then(info => { if (live) setLogoKey(info.logoKey ?? null); }, () => {});
    return () => { live = false; };
  }, [logoId, api]);

  useEffect(() => {
    if (!askApi || !api) return;
    let live = true;
    setFromApi({ state: 'loading' });
    api.schoolInfo().then(
      info => {
        if (!live) return;
        const name = info.org?.name?.trim();
        setFromApi(name ? { state: 'ready', name, shortName: info.org.shortName?.trim() || null, logoKey: info.logoKey ?? null } : { state: 'not-set-up' });
      },
      err => {
        if (!live) return;
        // The server answers "not set up yet" (no settings) with this code: that is not a failure.
        if (err instanceof DomainError && err.code === 'not-set-up') setFromApi({ state: 'not-set-up' });
        else setFromApi({ state: 'error', message: describeError(err) });
      },
    );
    return () => { live = false; };
  }, [askApi, api, attempt]);

  if (settings.loading) return { state: 'loading', name: null };
  if (settings.data) {
    const name = settings.data.org?.name?.trim() || null;
    if (!settings.data.setupCompletedAt) return { state: 'not-set-up', name };
    return { state: 'ready', name: name ?? 'Schola', shortName: settings.data.org?.shortName?.trim() || null, logoKey };
  }
  if (askApi) {
    if (fromApi.state === 'loading') return { state: 'loading', name: null };
    if (fromApi.state === 'ready') return { state: 'ready', name: fromApi.name, shortName: fromApi.shortName, logoKey: fromApi.logoKey };
    if (fromApi.state === 'not-set-up') return { state: 'not-set-up', name: null };
    return { state: 'error', name: null, message: fromApi.message, retry };
  }
  if (settings.error) return { state: 'error', name: null, message: settings.error, retry };
  return { state: 'not-set-up', name: null };
}
