import { useMemo } from 'react';
import { Banknote, HandCoins, Wallet } from 'lucide-react';
import { centsToDecimal, formatCents } from '../../../core/money';
import { Notice, Stat } from '../../../ui';
import { fileSlug } from './csv';
import {
  balances, moneyByKind, moneyByMethod, moneyByOffering, paymentsWithoutTerm, sliceTerm, totalCents, type ReportData,
} from './data';
import { offeringWithStatus } from './OverviewTab';
import { NoRows, ReportTable } from './ReportTable';
import { ExportButton, Money, TableCard, useCsvExport } from './shared';

/**
 * Money for one term: what came in (by method, by purpose, by offering) and
 * who still owes or is owed. Shown only to people allowed to see finances.
 */
export function MoneyTab({ data, termKey, termLabel, canExport, canSeeNames }: {
  data: ReportData; termKey: string; termLabel: string; canExport: boolean; canSeeNames: boolean;
}) {
  const exportCsv = useCsvExport();
  const slice = useMemo(() => sliceTerm(data, termKey), [data, termKey]);
  const byMethod = useMemo(() => moneyByMethod(slice.payments), [slice]);
  const byKind = useMemo(() => moneyByKind(slice.payments), [slice]);
  const byOffering = useMemo(() => moneyByOffering(slice), [slice]);
  const owed = useMemo(() => balances(slice, data.people), [slice, data.people]);
  const outside = useMemo(() => paymentsWithoutTerm(data), [data]);
  const slug = fileSlug(termLabel, 'term');

  const received = totalCents(slice.payments);
  const owes = owed.filter(b => b.balanceCents > 0);
  const credits = owed.filter(b => b.balanceCents < 0);
  const owesTotal = owes.reduce((n, b) => n + b.balanceCents, 0);
  const creditTotal = -credits.reduce((n, b) => n + b.balanceCents, 0);
  const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

  const groupCsv = (name: string, heading: string, rows: { label: string; count: number; cents: number }[]) => () => exportCsv(`${name}-${slug}`, [
    [heading, 'Payments', 'Amount'],
    ...rows.map(r => [r.label, r.count, centsToDecimal(r.cents)]),
    ['Total', slice.payments.length, centsToDecimal(received)],
  ]);
  const offeringCsv = () => exportCsv(`money-by-offering-${slug}`, [
    ['Number', 'Offering', 'Fees', 'At the door', 'Other', 'Total'],
    ...byOffering.rows.map(r => [
      r.offering.number, r.offering.title, centsToDecimal(r.feesCents), centsToDecimal(r.doorCents), centsToDecimal(r.otherCents),
      centsToDecimal(r.feesCents + r.doorCents + r.otherCents),
    ]),
    ['', 'Late fees, refunds and money not tied to one offering', '', '', '', centsToDecimal(byOffering.unassignedCents)],
  ]);
  const balanceCsv = () => exportCsv(`balances-${slug}`, [
    ['Name', 'Charged', 'Paid', 'Balance', 'Meaning'],
    ...owed.map(b => [b.name, centsToDecimal(b.chargedCents), centsToDecimal(b.paidCents), centsToDecimal(b.balanceCents), b.balanceCents > 0 ? 'Owes' : 'Credit (school owes them)']),
  ]);

  const exportBtn = (show: boolean, onClick: () => void) => (canExport && show ? <ExportButton onClick={onClick} label="Download this table (CSV)" /> : undefined);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Received for this term" value={formatCents(received)} icon={<Banknote className="w-6 h-6" />} hint={`${slice.payments.length} ${slice.payments.length === 1 ? 'payment' : 'payments'}, refunds taken off`} />
        <Stat label="Still owed to the school" value={formatCents(owesTotal)} icon={<Wallet className="w-6 h-6" />} hint={`By ${people(owes.length)}`} />
        <Stat label="Owed back to people (credits)" value={formatCents(creditTotal)} icon={<HandCoins className="w-6 h-6" />} hint={`To ${people(credits.length)}`} />
      </div>

      {outside.length > 0 && (
        <Notice tone="info">
          {formatCents(totalCents(outside))} in {outside.length} {outside.length === 1 ? 'payment is' : 'payments are'} not tied to any term
          (for example general donations or memberships) and {outside.length === 1 ? 'is' : 'are'} not counted here.
        </Notice>
      )}

      <TableCard id="report-method" title="Money received, by how it was paid" actions={exportBtn(byMethod.length > 0, groupCsv('money-by-method', 'How it was paid', byMethod))}>
        {byMethod.length === 0 ? <NoRows>No payments are recorded for {termLabel}.</NoRows> : (
          <ReportTable
            caption={`Money received for ${termLabel}, by how it was paid`}
            columns={[{ label: 'How it was paid' }, { label: 'Payments', numeric: true }, { label: 'Amount', numeric: true }]}
            rows={byMethod.map(r => ({ key: r.key, cells: [r.label, r.count, <Money key="m" cents={r.cents} />] }))}
            foot={['Total', slice.payments.length, <Money key="m" cents={received} />]}
          />
        )}
      </TableCard>

      <TableCard id="report-kind" title="Money received, by what it was for" description="Refunds are shown as negative amounts." actions={exportBtn(byKind.length > 0, groupCsv('money-by-purpose', 'What it was for', byKind))}>
        {byKind.length === 0 ? <NoRows>No payments are recorded for {termLabel}.</NoRows> : (
          <ReportTable
            caption={`Money received for ${termLabel}, by what it was for`}
            columns={[{ label: 'What it was for' }, { label: 'Payments', numeric: true }, { label: 'Amount', numeric: true }]}
            rows={byKind.map(r => ({ key: r.key, cells: [r.label, r.count, <Money key="m" cents={r.cents} />] }))}
            foot={['Total', slice.payments.length, <Money key="m" cents={received} />]}
          />
        )}
      </TableCard>

      <TableCard
        id="report-offering-money"
        title="Money for each offering"
        description="When one payment covered several offerings, it is shared out over them in the order they were booked, so these are estimates. Late fees, refunds and money not tied to one offering are in a row of their own."
        actions={exportBtn(byOffering.rows.length > 0, offeringCsv)}
      >
        {byOffering.rows.length === 0 ? <NoRows>No offerings are published for {termLabel}.</NoRows> : (
          <ReportTable
            caption={`Money for each offering, ${termLabel}`}
            columns={[{ label: 'Offering' }, { label: 'Fees', numeric: true }, { label: 'At the door', numeric: true }, { label: 'Other', numeric: true }, { label: 'Total', numeric: true }]}
            rows={[
              ...byOffering.rows.map(r => ({
                key: r.offering.id,
                cells: [
                  offeringWithStatus(r.offering), <Money key="f" cents={r.feesCents} />, <Money key="d" cents={r.doorCents} />,
                  <Money key="o" cents={r.otherCents} />, <Money key="t" cents={r.feesCents + r.doorCents + r.otherCents} />,
                ],
              })),
              ...(byOffering.unassignedCents !== 0
                ? [{ key: 'unassigned', cells: ['Late fees, refunds and money not tied to one offering', '', '', '', <Money key="u" cents={byOffering.unassignedCents} />] }]
                : []),
            ]}
            foot={['Total', '', '', '', <Money key="m" cents={received} />]}
          />
        )}
      </TableCard>

      <TableCard
        id="report-balances"
        title="Balances"
        description="What each person was charged for the places they hold (and any late fee) against what they paid for them. Donations and other payments are not counted against fees."
        actions={exportBtn(canSeeNames && owed.length > 0, balanceCsv)}
      >
        {owed.length === 0 ? <NoRows>Everyone has paid exactly what they were charged.</NoRows> : !canSeeNames ? (
          <NoRows>
            {people(owes.length)} {owes.length === 1 ? 'owes' : 'owe'} {formatCents(owesTotal)}, and {people(credits.length)}
            {' '}{credits.length === 1 ? 'is' : 'are'} owed {formatCents(creditTotal)}. Your account is not allowed to see people's names, so the list is not shown.
          </NoRows>
        ) : (
          <ReportTable
            caption={`Balances for ${termLabel}, largest amount owed first`}
            columns={[{ label: 'Name' }, { label: 'Charged', numeric: true }, { label: 'Paid', numeric: true }, { label: 'Balance', numeric: true }]}
            rows={owed.map(b => ({
              key: b.personId,
              cells: [
                b.name, <Money key="c" cents={b.chargedCents} />, <Money key="p" cents={b.paidCents} />,
                b.balanceCents > 0 ? `Owes ${formatCents(b.balanceCents)}` : `Credit ${formatCents(-b.balanceCents)}`,
              ],
            }))}
          />
        )}
      </TableCard>
    </div>
  );
}
