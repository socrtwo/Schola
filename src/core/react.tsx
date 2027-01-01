/**
 * React access to the active store and the signed-in user. Every screen uses
 * these hooks; none imports a storage connector directly.
 *
 *   const offerings = useQuery('offerings', { where: { termId } });
 *   const canEdit = usePermission('offerings.edit');
 *   const save = useAction();  await save(() => store.collection('offerings').update(id, patch));
 */
import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import type { AuthProvider, SignedInUser } from './auth';
import type { MailService } from './mail/types';
import type { PublicRegistrationApi } from './publicRegistration';
import { describeError } from './errors';
import type { CollectionName, ID, RecordTypes, Settings } from './model';
import { SETTINGS_ID } from './model';
import { can, canSeeEmail, permissionsFor, type Permission } from './roles';
import type { DataStore, Query } from './store';

interface SchoolContextValue {
  store: DataStore;
  auth: AuthProvider;
  user: SignedInUser | null;
  publicApi: PublicRegistrationApi | null;
  mail: MailService | null;
}

const SchoolContext = createContext<SchoolContextValue | null>(null);

export function SchoolProvider({ store, auth, publicApi = null, mail = null, children }: {
  store: DataStore;
  auth: AuthProvider;
  /** What the public pages use; null where this mode offers no public registration. */
  publicApi?: PublicRegistrationApi | null;
  /** Sends the school's emails; null where staff send them from their own program. */
  mail?: MailService | null;
  children: ReactNode;
}) {
  const [user, setUser] = useState<SignedInUser | null>(() => auth.current());
  useEffect(() => {
    setUser(auth.current());
    return auth.onChange(setUser);
  }, [auth]);
  const value = useMemo(() => ({ store, auth, user, publicApi, mail }), [store, auth, user, publicApi, mail]);
  return <SchoolContext.Provider value={value}>{children}</SchoolContext.Provider>;
}

function useSchool(): SchoolContextValue {
  const v = useContext(SchoolContext);
  if (!v) throw new Error('useStore/useAuth used outside <SchoolProvider>.');
  return v;
}

export function useStore(): DataStore {
  return useSchool().store;
}

export function useAuth(): { auth: AuthProvider; user: SignedInUser | null } {
  const { auth, user } = useSchool();
  return { auth, user };
}

/** The public catalog/registration API, or null where this mode has none. */
export function usePublicApi(): PublicRegistrationApi | null {
  return useSchool().publicApi;
}

/** What sends the school's emails, or null where this mode has no server for it. */
export function useMail(): MailService | null {
  return useSchool().mail;
}

export function usePermission(permission: Permission): boolean {
  const { user } = useSchool();
  return !!user && can(user.roles, permission);
}

/** Whether the signed-in person may see email addresses (people.viewContact or people.viewEmail). */
export function useCanSeeEmail(): boolean {
  const { user } = useSchool();
  return !!user && canSeeEmail(user.roles);
}

export function usePermissions(): Set<Permission> {
  const { user } = useSchool();
  return useMemo(() => permissionsFor(user?.roles ?? []), [user]);
}

export interface QueryState<T> {
  data: T;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

/** Records of a collection, kept current as the collection changes. */
export function useQuery<K extends CollectionName>(
  name: K,
  query?: Query<RecordTypes[K]>,
): QueryState<RecordTypes[K][]> {
  const store = useStore();
  const key = JSON.stringify(query ?? null);
  const [state, setState] = useState<{ data: RecordTypes[K][]; loading: boolean; error: string | null }>(
    { data: [], loading: true, error: null },
  );
  const seq = useRef(0);
  const load = useCallback(() => {
    const mine = ++seq.current;
    store.collection(name).list(query).then(
      data => { if (mine === seq.current) setState({ data, loading: false, error: null }); },
      err => { if (mine === seq.current) setState(s => ({ ...s, loading: false, error: describeError(err) })); },
    );
  }, [store, name, key]);
  useEffect(() => {
    load();
    return store.subscribe(name, load);
  }, [store, name, load]);
  return { ...state, refresh: load };
}

/** One record by id (null while loading or when missing). */
export function useRecord<K extends CollectionName>(name: K, id: ID | null | undefined): QueryState<RecordTypes[K] | null> {
  const store = useStore();
  const [state, setState] = useState<{ data: RecordTypes[K] | null; loading: boolean; error: string | null }>(
    { data: null, loading: !!id, error: null },
  );
  const seq = useRef(0);
  const load = useCallback(() => {
    const mine = ++seq.current;
    if (!id) { setState({ data: null, loading: false, error: null }); return; }
    store.collection(name).get(id).then(
      data => { if (mine === seq.current) setState({ data, loading: false, error: null }); },
      err => { if (mine === seq.current) setState(s => ({ ...s, loading: false, error: describeError(err) })); },
    );
  }, [store, name, id]);
  useEffect(() => {
    load();
    return store.subscribe(name, load);
  }, [store, name, load]);
  return { ...state, refresh: load };
}

/** The settings record (null until loaded, or before setup has run). */
export function useSettings(): QueryState<Settings | null> {
  return useRecord('settings', SETTINGS_ID);
}

export interface ActionResult<R> {
  ok: boolean;
  value?: R;
  /** Message safe to show; set when ok is false. Nothing was saved in that case. */
  error?: string;
}

/**
 * Runs a change and reports honestly whether it was saved: a screen shows
 * "Saved" only when ok is true. Never throws.
 */
export function useAction(): <R>(work: () => Promise<R>) => Promise<ActionResult<R>> {
  return useCallback(async <R,>(work: () => Promise<R>) => {
    try {
      return { ok: true, value: await work() };
    } catch (err) {
      return { ok: false, error: describeError(err) };
    }
  }, []);
}
