/**
 * Emails (#/admin/reminders, permission communications.send): this week's
 * email, a letter to a group, and what became of every email. With a server
 * (src/core/mail) Schola sends them; otherwise it prepares them and staff send
 * them from their own program.
 */
import { useState } from 'react';
import { History, Mail, Users } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { usePermission, useSettings } from '../../core/react';
import { Notice, PageHeader, TabPanel, Tabs, type TabDef } from '../../ui';
import { useSending } from './mail/useSending';
import { ComposeGroup } from './reminders/ComposeGroup';
import { ComposeWeekly } from './reminders/ComposeWeekly';
import { MessageHistory } from './reminders/History';
import { LoadError } from './reports/shared';

type Tab = 'compose' | 'group' | 'history';

export default function Reminders() {
  const canSend = usePermission('communications.send');
  const settings = useSettings();
  const sending = useSending();
  // From the screen where an offering is cancelled: a letter to the people who have a place in it.
  const cancelled = useSearchParams()[0].get('cancelled');
  const [tab, setTab] = useState<Tab>(cancelled ? 'group' : 'compose');
  const waiting = sending.status?.waiting ?? 0;

  const tabs: TabDef<Tab>[] = [
    { id: 'compose', label: "This week's email", icon: <Mail className="w-5 h-5" aria-hidden="true" /> },
    { id: 'group', label: 'Write to a group', icon: <Users className="w-5 h-5" aria-hidden="true" /> },
    { id: 'history', label: waiting ? `Sent and waiting (${waiting})` : sending.on ? 'Sent and waiting' : 'History', icon: <History className="w-5 h-5" aria-hidden="true" /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Emails"
        description="“This week at” your school, a letter to a group, and what was sent."
      />
      {!canSend ? (
        <Notice tone="warning">Your account is not allowed to send messages. Ask an administrator if you need to.</Notice>
      ) : settings.error ? (
        <LoadError what="the settings" error={settings.error} />
      ) : settings.loading || sending.loading ? (
        <p role="status" className="text-base text-gray-800">Loading…</p>
      ) : !settings.data ? (
        <Notice tone="warning">Schola has not been set up yet. Finish the setup first; the email uses the school's name and phone number.</Notice>
      ) : (
        <>
          {sending.error && <Notice tone="warning" title="Schola could not ask whether the server sends emails">{sending.error}</Notice>}
          {sending.status?.problem && <Notice tone="danger" title={sending.on ? 'The school’s mail account did not take the last emails' : 'Sending is off'}>{sending.status.problem}</Notice>}
          <Tabs tabs={tabs} value={tab} onChange={setTab} label="Emails" idBase="weekly" />
          <TabPanel idBase="weekly" id={tab}>
            {tab === 'compose' ? <ComposeWeekly settings={settings.data} sending={sending} /> : tab === 'group' ? <ComposeGroup settings={settings.data} sending={sending} cancelled={cancelled} /> : <MessageHistory sending={sending} />}
          </TabPanel>
        </>
      )}
    </div>
  );
}
