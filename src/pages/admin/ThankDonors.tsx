/** Donations waiting for a personal thank-you (#/admin/thanks): a letter to print, and a note of who was thanked. */
import { useState } from 'react';
import { HeartHandshake, Printer } from 'lucide-react';
import { recordAudit } from '../../core/audit';
import { donationsToThank, financeRules } from '../../core/finance';
import type { Payment, Person } from '../../core/model';
import { formatCents } from '../../core/money';
import { personName } from '../../core/people';
import { useAuth, useQuery, useSettings, useStore } from '../../core/react';
import { formatDate, localISODate } from '../../core/text';
import { EmptyState, Modal, Notice, PageHeader, TextAreaField, useSave, useToast } from '../../ui';
import { LoadError, TableCard, TD, TD_NUM, TH, TH_NUM } from './reports/shared';
import { PRINT_DOC_CLASS, PrintStyles, startPrint } from './rosters/print';

export default function ThankDonors() {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const settings = useSettings();
  const payments = useQuery('payments', { where: { kind: 'donation' } });
  const people = useQuery('people');
  const [writing, setWriting] = useState<Payment | null>(null);
  const rules = financeRules(settings.data);
  const waiting = donationsToThank(payments.data, rules);
  const done = payments.data.filter(p => p.thankedOn).sort((a, b) => b.thankedOn!.localeCompare(a.thankedOn!)).slice(0, 20);
  const person = (p: Payment) => people.data.find(x => x.id === p.personId) ?? null;
  const name = (p: Payment) => { const x = person(p); return x ? personName(x) : 'No name recorded'; };
  const error = payments.error ?? people.error;

  const thanked = (p: Payment) => save(async () => {
    await store.collection('payments').update(p.id, { thankedOn: localISODate(), thankedBy: user?.displayName || user?.email || 'Staff' }, { expectedVersion: p.version });
    await recordAudit(store, user, { action: 'update', collection: 'payments', recordId: p.id, summary: `Thanked ${name(p)} for a donation of ${formatCents(p.amountCents)}.` });
  }, `Noted that ${name(p)} was thanked.`);

  return (
    <div className="space-y-6">
      <PageHeader title="Thank donors" description={rules.thankFromCents === null ? 'The thank-you list is turned off in the money rules.' : `Donations of ${formatCents(rules.thankFromCents)} or more that nobody has been thanked for yet.`} />
      {error && <LoadError what="the donations" error={error} />}
      {payments.loading || people.loading || settings.loading ? <p role="status">Loading…</p> : waiting.length === 0 ? (
        <EmptyState icon={<HeartHandshake className="w-10 h-10" />} title="Everyone has been thanked" />
      ) : (
        <TableCard id="thanks-waiting" title={`To thank (${waiting.length})`}>
          <table className="min-w-full">
            <caption className="sr-only">Donors to thank</caption>
            <thead className="bg-gray-50"><tr><th scope="col" className={TH}>Received</th><th scope="col" className={TH}>From</th><th scope="col" className={TH_NUM}>Amount</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody className="divide-y divide-gray-200">
              {waiting.map(p => (
                <tr key={p.id}>
                  <td className={`${TD} whitespace-nowrap`}>{formatDate(p.receivedOn)}</td>
                  <td data-main className={`${TD} font-semibold`}>{name(p)}{p.notes && <span className="block font-normal text-gray-700">{p.notes}</span>}</td>
                  <td className={TD_NUM}>{formatCents(p.amountCents)}</td>
                  <td className={TD}><div className="flex flex-wrap gap-2 justify-end">
                    <button type="button" className="btn-primary" onClick={() => setWriting(p)}>Write a letter<span className="sr-only"> to {name(p)}</span></button>
                    <button type="button" className="btn-secondary" onClick={() => void thanked(p)}>Already thanked<span className="sr-only">: {name(p)}</span></button>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableCard>
      )}
      {done.length > 0 && (
        <TableCard id="thanks-done" title="Thanked lately">
          <table className="min-w-full">
            <caption className="sr-only">Donors thanked lately</caption>
            <thead className="bg-gray-50"><tr><th scope="col" className={TH}>Thanked</th><th scope="col" className={TH}>Donor</th><th scope="col" className={TH_NUM}>Amount</th><th scope="col" className={TH}>By</th></tr></thead>
            <tbody className="divide-y divide-gray-200">
              {done.map(p => <tr key={p.id}><td className={`${TD} whitespace-nowrap`}>{formatDate(p.thankedOn!)}</td><td data-main className={TD}>{name(p)}</td><td className={TD_NUM}>{formatCents(p.amountCents)}</td><td className={TD}>{p.thankedBy}</td></tr>)}
            </tbody>
          </table>
        </TableCard>
      )}
      {writing && settings.data && (
        <Letter payment={writing} person={person(writing)} orgName={settings.data.org.name} signer={user?.displayName ?? ''} onClose={() => setWriting(null)}
          onThanked={async () => { if ((await thanked(writing)).ok) setWriting(null); }} />
      )}
    </div>
  );
}

function Letter({ payment, person, orgName, signer, onClose, onThanked }: {
  payment: Payment; person: Person | null; orgName: string; signer: string; onClose: () => void; onThanked: () => Promise<void>;
}) {
  const toast = useToast();
  const [text, setText] = useState([
    `Dear ${person ? personName(person) : 'Friend'},`, '',
    `Thank you for your gift of ${formatCents(payment.amountCents)}, which we received on ${formatDate(payment.receivedOn)}. Your generosity helps ${orgName || 'our school'} offer classes and events that our neighbors enjoy and learn from.`, '',
    'With gratitude,', '', '', signer, orgName,
  ].join('\n'));
  const [printed, setPrinted] = useState(false);
  return (
    <>
      <PrintStyles size="letter portrait" margin="1in" />
      <Modal title="Thank-you letter" size="lg" onClose={onClose}
        footer={<>
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
          <button type="button" className={printed ? 'btn-secondary' : 'btn-primary'} onClick={() => { if (startPrint()) setPrinted(true); else toast.error("Printing could not be started. Use your browser's own Print command."); }}><Printer className="w-5 h-5" aria-hidden="true" />Print</button>
          <button type="button" className={printed ? 'btn-primary' : 'btn-secondary'} onClick={() => void onThanked()}>It is sent: mark as thanked</button>
        </>}>
        <div className="space-y-4">
          <TextAreaField label="The letter" rows={14} value={text} onChange={e => setText(e.target.value)} help="Change it as you like. The changes are for this letter only." data-autofocus />
          <Notice>This is a thank-you, not a tax receipt. Schola does not say whether a gift is tax-deductible: ask the treasurer before adding that.</Notice>
        </div>
      </Modal>
      <div className={`${PRINT_DOC_CLASS} hidden print:block text-[12pt]`} data-testid="print-document">
        <p>{orgName}</p>
        <p className="my-6">{formatDate(localISODate())}</p>
        {person && <p className="mb-8 whitespace-pre-line">{[personName(person), person.street, [person.city, [person.state, person.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join('\n')}</p>}
        <p className="whitespace-pre-line leading-relaxed">{text}</p>
      </div>
    </>
  );
}
