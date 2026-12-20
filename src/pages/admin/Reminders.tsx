/**
 * Weekly email (#/admin/reminders, permission communications.send).
 *
 * "This week at <school>": every meeting in the chosen week (each meeting of
 * repeating courses included) with number, title, time, place and presenter,
 * as plain text and formatted HTML; the people who allow email; copy, mailto:
 * and CSV hand-offs to the staff member's own email program; and a history of
 * what staff recorded as sent. Schola does not send email itself yet.
 */
import { useState } from 'react';
import { History, Mail } from 'lucide-react';
import { usePermission, useSettings } from '../../core/react';
import { Notice, PageHeader, TabPanel, Tabs, type TabDef } from '../../ui';
import { ComposeWeekly } from './reminders/ComposeWeekly';
import { MessageHistory } from './reminders/History';
import { LoadError } from './reports/shared';

type Tab = 'compose' | 'history';

export default function Reminders() {
  const canSend = usePermission('communications.send');
  const settings = useSettings();
  const [tab, setTab] = useState<Tab>('compose');

  const tabs: TabDef<Tab>[] = [
    { id: 'compose', label: "This week's email", icon: <Mail className="w-5 h-5" aria-hidden="true" /> },
    { id: 'history', label: 'History', icon: <History className="w-5 h-5" aria-hidden="true" /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Weekly email"
        description="Prepare “This week at” your school: everything that meets in the coming week, ready to send from your own email program."
      />
      {!canSend ? (
        <Notice tone="warning">Your account is not allowed to send messages. Ask an administrator if you need to.</Notice>
      ) : settings.error ? (
        <LoadError what="the settings" error={settings.error} />
      ) : settings.loading ? (
        <p role="status" className="text-base text-gray-800">Loading…</p>
      ) : !settings.data ? (
        <Notice tone="warning">Schola has not been set up yet. Finish the setup first; the email uses the school's name and phone number.</Notice>
      ) : (
        <>
          <Tabs tabs={tabs} value={tab} onChange={setTab} label="Weekly email" idBase="weekly" />
          <TabPanel idBase="weekly" id={tab}>
            {tab === 'compose' ? <ComposeWeekly settings={settings.data} /> : <MessageHistory />}
          </TabPanel>
        </>
      )}
    </div>
  );
}
