import { useMemo } from 'react';
import { byId, type MailRecords } from '../../../core/mail/facts';
import { useQuery, useSettings } from '../../../core/react';

/** What the emails and letters are written from; null until all of it is there. */
export function useMailRecords(): { records: MailRecords | null; error: string | null } {
  const settings = useSettings();
  const offerings = useQuery('offerings');
  const venues = useQuery('venues');
  const presenters = useQuery('presenters');
  const loading = settings.loading || offerings.loading || venues.loading || presenters.loading;
  const records = useMemo(() => (loading || !settings.data ? null
    : { settings: settings.data, offerings: byId(offerings.data), venues: byId(venues.data), presenters: byId(presenters.data) }),
  [loading, settings.data, offerings.data, venues.data, presenters.data]);
  return { records, error: settings.error ?? offerings.error ?? venues.error ?? presenters.error };
}
