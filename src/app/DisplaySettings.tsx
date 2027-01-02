import { useState } from 'react';
import { Type } from 'lucide-react';
import { CheckboxField, Modal } from '../ui';
import { TEXT_SIZES, useDisplayPrefs } from './display';

/**
 * "Text size and contrast" button and dialog, on every page (public and
 * editors'). Changes apply at once and are remembered on this device.
 */
export function DisplaySettingsButton({ tone = 'light', signOnly = false }: { tone?: 'light' | 'dark' | 'link'; /** Only “Aa” is seen; the name stays for screen readers. */ signOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  const cls = tone === 'dark'
    ? 'inline-flex items-center gap-2 min-h-[44px] px-3 rounded-lg font-semibold text-white hover:bg-white/10 ' +
      'focus:outline-none focus-visible:ring-4 focus-visible:ring-white/70'
    : tone === 'link'
      ? 'inline-flex items-center gap-2 min-h-[48px] sm:min-h-[44px] px-3 rounded-lg font-semibold text-[var(--site-deep)] text-lg sm:text-base hover:bg-[var(--site-tint)] ' +
        'underline-offset-4 hover:underline focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-300'
      : 'btn-secondary';
  return (
    <>
      <button type="button" className={cls} title={signOnly ? 'Text size' : undefined} onClick={() => setOpen(true)} aria-haspopup="dialog">
        {signOnly ? <span aria-hidden="true" className="text-xl font-bold">A<span className="text-sm">a</span></span> : <Type className="w-5 h-5 shrink-0" aria-hidden="true" />}
        <span className={signOnly ? 'sr-only' : ''}>Text size</span>
      </button>
      {open && <DisplaySettingsDialog onClose={() => setOpen(false)} />}
    </>
  );
}

export function DisplaySettingsDialog({ onClose }: { onClose: () => void }) {
  const [prefs, setPrefs] = useDisplayPrefs();
  const [notKept, setNotKept] = useState(false);
  const change = (next: typeof prefs) => setNotKept(!setPrefs(next));
  return (
    <Modal
      title="Text size and contrast"
      onClose={onClose}
      footer={<button type="button" className="btn-primary" onClick={onClose}>Done</button>}
    >
      <div className="space-y-5">
        <fieldset>
          <legend className="field-label">Text size</legend>
          <p className="field-help">Makes all the writing on every page bigger. Changes right away.</p>
          <div className="grid gap-2 sm:grid-cols-2 mt-2">
            {TEXT_SIZES.map(t => (
              <label
                key={t.id}
                className={`flex items-center gap-3 min-h-[48px] px-3 rounded-lg border cursor-pointer ${
                  prefs.textSize === t.id ? 'border-blue-700 bg-blue-50' : 'border-gray-400 bg-white'}`}
              >
                <input
                  type="radio"
                  name="schola-text-size"
                  value={t.id}
                  checked={prefs.textSize === t.id}
                  onChange={() => change({ ...prefs, textSize: t.id })}
                  className="h-5 w-5 shrink-0 accent-blue-700"
                />
                <span className="text-base text-gray-900">{t.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <CheckboxField
          label="High contrast"
          help="Black text, darker borders and underlined links, for easier reading."
          checked={prefs.highContrast}
          onChange={e => change({ ...prefs, highContrast: e.target.checked })}
        />
        {notKept && (
          <p className="text-base text-amber-900" role="status">
            This device would not let Schola remember the choice. It applies until you close Schola.
          </p>
        )}
        <p className="text-sm text-gray-700">These choices are kept on this device only.</p>
      </div>
    </Modal>
  );
}
