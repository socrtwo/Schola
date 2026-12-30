import { useEffect, useState } from 'react';
import { TextField } from '../../../ui';

/** A number that counts once it has been written to the end. `unit`: points for one of what is shown, e.g. 72 for inches. */
export function NumberField({ label, value, unit = 1, digits = 2, min, max, onChange, disabled }: {
  label: string; value: number; unit?: number; digits?: number; min: number; max: number; onChange: (v: number) => void; disabled?: boolean;
}) {
  const shown = String(Number((value / unit).toFixed(digits)));
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const take = () => {
    const n = Number(text.replace(',', '.'));
    if (!text.trim() || !Number.isFinite(n)) { setText(shown); return; }
    const v = Math.max(min, Math.min(max, n * unit));
    if (Math.abs(v - value) > 0.004) onChange(v); else setText(shown);
  };
  return <TextField label={label} value={text} inputMode="decimal" autoComplete="off" disabled={disabled} onChange={e => setText(e.target.value)} onBlur={take} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); take(); } }} />;
}

export function SliderField({ label, value, min, max, step, onChange, disabled, words }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; disabled?: boolean; words?: (v: number) => string;
}) {
  return (
    <label className="block">
      <span className="field-label">{label}{words && <span className="font-normal text-gray-700"> {words(value)}</span>}</span>
      <input type="range" className="w-full h-11 cursor-pointer" min={min} max={max} step={step} value={value} disabled={disabled} aria-valuetext={words?.(value)} onChange={e => onChange(Number(e.target.value))} />
    </label>
  );
}
