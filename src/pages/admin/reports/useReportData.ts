import { useEffect, useMemo, useRef, useState } from 'react';
import { describeError } from '../../../core/errors';
import type { CollectionName, RecordTypes } from '../../../core/model';
import { useStore } from '../../../core/react';
import type { ReportData } from './data';

/** Every record of a collection, kept up to date; nothing at all when not enabled. */
function useAll<K extends CollectionName>(name: K, enabled: boolean) {
  const store = useStore();
  const [state, setState] = useState<{ data: RecordTypes[K][]; loaded: boolean; error: string | null }>(
    { data: [], loaded: false, error: null },
  );
  const seq = useRef(0);
  useEffect(() => {
    if (!enabled) { seq.current++; setState({ data: [], loaded: true, error: null }); return; }
    setState(s => ({ ...s, loaded: false }));
    const load = () => {
      const mine = ++seq.current;
      store.collection(name).list().then(
        data => { if (mine === seq.current) setState({ data, loaded: true, error: null }); },
        err => { if (mine === seq.current) setState(s => ({ ...s, loaded: true, error: describeError(err) })); },
      );
    };
    load();
    return store.subscribe(name, load);
  }, [store, name, enabled]);
  return state;
}

const WHAT: Record<string, string> = {
  offerings: 'the offerings', enrollments: 'the enrollments', registrations: 'the registrations',
  payments: 'the payments', sessions: 'the meeting records', attendance: 'the attendance records', people: 'the people',
};

/**
 * The records the interim reports work from. Payments are read only for
 * people allowed to see money, and people records only for those allowed to
 * see names. Every record is read and summed here on the device; the full
 * reports unit may move the sums to the server later.
 */
export function useReportData({ money, people }: { money: boolean; people: boolean }) {
  const offerings = useAll('offerings', true);
  const enrollments = useAll('enrollments', true);
  const registrations = useAll('registrations', true);
  const payments = useAll('payments', money);
  const sessions = useAll('sessions', true);
  const attendance = useAll('attendance', true);
  const persons = useAll('people', people);

  const parts = { offerings, enrollments, registrations, payments, sessions, attendance, people: persons };
  const failed = Object.entries(parts).find(([, p]) => p.error);
  const loading = Object.values(parts).some(p => !p.loaded);

  const data = useMemo<ReportData>(() => ({
    offerings: offerings.data, enrollments: enrollments.data, registrations: registrations.data,
    payments: payments.data, sessions: sessions.data, attendance: attendance.data, people: persons.data,
  }), [offerings.data, enrollments.data, registrations.data, payments.data, sessions.data, attendance.data, persons.data]);

  return {
    data,
    loading,
    error: failed ? { what: WHAT[failed[0]] ?? failed[0], message: failed[1].error as string } : null,
  };
}
