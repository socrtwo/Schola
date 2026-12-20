/** The fictional demonstration school. Offered only while there are no offerings and no people. */
import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useAuth, useStore } from '../../../core/react';
import { loadDemoData } from '../../../storage/demo';
import { ConfirmDialog, Notice, useToast } from '../../../ui';
import { Section, explainFailure } from './shared';

export function DemoSection({ today }: { today?: string }) {
  const store = useStore();
  const { user } = useAuth();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState<{ offerings: number; people: number; registrations: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const doLoad = async () => {
    setConfirming(false);
    setBusy(true);
    setError(null);
    try {
      await loadDemoData(store, { user, today });
      // Count what is actually there now, rather than what was meant to be written.
      const [offerings, people, registrations] = await Promise.all([
        store.collection('offerings').count(), store.collection('people').count(), store.collection('registrations').count(),
      ]);
      setLoaded({ offerings, people, registrations });
      toast.success('The demonstration data was added.');
    } catch (err) {
      setError(explainFailure(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section id="data-demo" icon={<Sparkles className="w-6 h-6" />} title="Try Schola with demonstration data">
      {loaded ? (
        <Notice tone="success" title="Demonstration data added">
          The fictional Keese School now has {loaded.offerings} offerings, {loaded.people} people and {loaded.registrations} registrations.
          Every name, address, email and phone number is made up. When you are ready to start for real, restore a backup or move to
          new, empty storage.
        </Notice>
      ) : (
        <>
          <p className="text-base text-gray-800">
            This school has no offerings and no people yet. To look around first, you can fill it with a fictional school: two
            terms of lectures, trips and courses, with people, registrations, payments and attendance. Nobody in it is real.
          </p>
          <button type="button" className="btn-secondary" onClick={() => setConfirming(true)} disabled={busy}>
            {busy ? 'Adding the demonstration data…' : 'Add demonstration data…'}
          </button>
          {busy && <p role="status" className="text-base text-gray-700">Adding the demonstration data…</p>}
        </>
      )}
      {error && <Notice tone="danger" title="The demonstration data was not added">{error}</Notice>}
      {confirming && (
        <ConfirmDialog
          title="Add the demonstration data?"
          confirmLabel="Add demonstration data"
          onCancel={() => setConfirming(false)}
          onConfirm={doLoad}
        >
          <p>Schola will fill “{store.label}” with a fictional school so you can try every screen.</p>
          <p>Use it to practise, not for real records: it is easiest to start real work in new, empty storage.</p>
        </ConfirmDialog>
      )}
    </Section>
  );
}
