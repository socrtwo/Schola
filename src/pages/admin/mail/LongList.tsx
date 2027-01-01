import { daysForNews } from '../../../core/mail/types';
import { Notice } from '../../../ui';

/** Says so when the weekly email cannot reach the whole mailing list in one day. */
export function LongList({ addresses, limit }: { addresses: number; limit: number }) {
  const days = daysForNews(addresses, limit);
  if (days < 2) return null;
  return (
    <Notice tone="warning" title={`The weekly email takes ${days} days to reach everybody`}>
      The mailing list has {addresses} addresses, and the school's email account may send {limit} emails a day. Some of them are kept for
      confirmations. If your mail provider allows more, an administrator can enter a higher number in Settings, under Email. If it does not, Part
      4b of the Supabase setup guide names services for longer lists.
      {days > 6 && ' After six days Schola gives up on the rest, because the week is over.'}
    </Notice>
  );
}
