/**
 * #/admin/data — where the data is kept, backups and restores, moving to
 * another storage mode, bringing over Schola 1.x records and the
 * demonstration data.
 *
 * Seeing the page and downloading a backup need data.export. Restoring,
 * importing and loading demonstration data need data.import; moving the data
 * needs storage.manage. Every change is checked before success is shown.
 */
import { useState } from 'react';
import { usePermission, useQuery } from '../../core/react';
import type { LegacyImportOptions } from '../../storage/legacyV1';
import { hasLegacyV1Data } from '../../storage/legacyV1';
import type { ConnectorModule } from '../../storage/registry';
import { Notice, PageHeader } from '../../ui';
import { BackupSection } from './data/BackupSection';
import { DemoSection } from './data/DemoSection';
import { LegacySection } from './data/LegacySection';
import { StorageModeSection } from './data/StorageModeSection';
import { SwitchSection } from './data/SwitchSection';

export interface DataStorageProps {
  /** Reloads the app after a storage switch (default: reload the page). */
  reload?: () => void;
  /** How long the "moved and checked" message shows before the reload. */
  reloadDelayMs?: number;
  /** Storage modes to offer for a switch (default: those available on this device). */
  loadSwitchChoices?: () => Promise<ConnectorModule[]>;
  /** Where Schola 1.x records are read from (default: this browser's localStorage). */
  legacyStorage?: LegacyImportOptions['storage'];
  /** The day used for the demonstration data's dates (default: today). */
  today?: string;
}

const defaultReload = () => { window.location.reload(); };

export default function DataStorage({
  reload = defaultReload, reloadDelayMs = 4000, loadSwitchChoices, legacyStorage, today,
}: DataStorageProps = {}) {
  const canView = usePermission('data.export');
  const canImport = usePermission('data.import');
  const canSwitch = usePermission('storage.manage');

  const offerings = useQuery('offerings', { limit: 1 });
  const people = useQuery('people', { limit: 1 });
  const [legacy] = useState(() => hasLegacyV1Data(legacyStorage));
  // Once the demonstration section has been shown, keep it until the page is left, so its result stays visible.
  const [demoShown, setDemoShown] = useState(false);
  const emptySchool = !offerings.loading && !people.loading && !offerings.error && !people.error
    && offerings.data.length === 0 && people.data.length === 0;
  if (canImport && emptySchool && !demoShown) setDemoShown(true);

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Data, backup and storage" />
        <Notice tone="warning" title="This page is for administrators">
          Backups and storage settings are open to administrators, registrars and treasurers. Ask an administrator if you need a backup.
        </Notice>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Data, backup and storage"
        description="Where Schola keeps the school's records, how to make and restore backups, and how to move the data somewhere else."
      />
      {!(canImport && canSwitch) && (
        <Notice tone="info">
          {canImport
            ? 'Only an administrator can move the data to another storage mode.'
            : 'You can download backups here. Restoring a backup, bringing in records and moving the data are for administrators.'}
        </Notice>
      )}
      <StorageModeSection />
      <BackupSection />
      {canSwitch && <SwitchSection reload={reload} reloadDelayMs={reloadDelayMs} loadChoices={loadSwitchChoices} />}
      {canImport && legacy && <LegacySection storage={legacyStorage} />}
      {canImport && demoShown && <DemoSection today={today} />}
    </div>
  );
}
