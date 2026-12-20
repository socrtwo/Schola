/**
 * Display preferences: larger text and high contrast, remembered on this
 * device (localStorage `schola:display`) and applied as classes on <html>.
 * The CSS for the classes is in the "App shell" section at the end of
 * src/index.css.
 */
import { useCallback, useEffect, useState } from 'react';

export type TextSize = 'standard' | 'large' | 'larger' | 'largest';

export interface DisplayPrefs {
  textSize: TextSize;
  highContrast: boolean;
}

export const DISPLAY_KEY = 'schola:display';
export const DEFAULT_DISPLAY: DisplayPrefs = { textSize: 'standard', highContrast: false };

export const TEXT_SIZES: { id: TextSize; label: string; className: string | null }[] = [
  { id: 'standard', label: 'Standard', className: null },
  { id: 'large', label: 'Large', className: 'schola-text-large' },
  { id: 'larger', label: 'Larger', className: 'schola-text-larger' },
  { id: 'largest', label: 'Largest', className: 'schola-text-largest' },
];
export const HIGH_CONTRAST_CLASS = 'schola-high-contrast';

const CHANGE_EVENT = 'schola:display-change';

export function loadDisplayPrefs(): DisplayPrefs {
  try {
    const raw = globalThis.localStorage?.getItem(DISPLAY_KEY);
    if (!raw) return { ...DEFAULT_DISPLAY };
    const p = JSON.parse(raw) as Partial<DisplayPrefs>;
    return {
      textSize: TEXT_SIZES.some(t => t.id === p.textSize) ? p.textSize as TextSize : 'standard',
      highContrast: p.highContrast === true,
    };
  } catch {
    return { ...DEFAULT_DISPLAY };
  }
}

/** Returns false when the device would not remember the choice (it still applies until Schola closes). */
export function saveDisplayPrefs(prefs: DisplayPrefs): boolean {
  try {
    const text = JSON.stringify(prefs);
    globalThis.localStorage?.setItem(DISPLAY_KEY, text);
    return globalThis.localStorage?.getItem(DISPLAY_KEY) === text;
  } catch {
    return false;
  }
}

export function applyDisplayPrefs(prefs: DisplayPrefs, root: HTMLElement | undefined = globalThis.document?.documentElement): void {
  if (!root) return;
  for (const t of TEXT_SIZES) if (t.className) root.classList.toggle(t.className, t.id === prefs.textSize);
  root.classList.toggle(HIGH_CONTRAST_CLASS, prefs.highContrast);
}

/** The current preferences and a setter that applies, remembers and shares them across the page. */
export function useDisplayPrefs(): [DisplayPrefs, (next: DisplayPrefs) => boolean] {
  const [prefs, setPrefs] = useState<DisplayPrefs>(loadDisplayPrefs);
  useEffect(() => {
    const onChange = (e: Event) => setPrefs((e as CustomEvent<DisplayPrefs>).detail);
    globalThis.addEventListener?.(CHANGE_EVENT, onChange);
    return () => globalThis.removeEventListener?.(CHANGE_EVENT, onChange);
  }, []);
  const update = useCallback((next: DisplayPrefs) => {
    applyDisplayPrefs(next);
    const kept = saveDisplayPrefs(next);
    setPrefs(next);
    globalThis.dispatchEvent?.(new CustomEvent(CHANGE_EVENT, { detail: next }));
    return kept;
  }, []);
  return [prefs, update];
}
