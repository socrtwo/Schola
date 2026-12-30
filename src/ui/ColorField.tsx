import { useEffect, useId, useState } from 'react';
import { isColor } from '../core/page/color';

/** A color: with the device's own color window, or typed as #rrggbb. */
export function ColorField({ label, value, onChange, choices = [], className }: { label: string; value: string; onChange: (color: string) => void; choices?: readonly string[]; className?: string }) {
  const id = useId();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <div className={className} role="group" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`} className="field-label">{label}</span>
      <div className="flex items-center gap-2">
        <input type="color" aria-label={`${label}: choose`} className="h-11 w-14 shrink-0 rounded border border-gray-400 bg-white p-1 cursor-pointer" value={isColor(value) ? value : '#000000'} onChange={e => onChange(e.target.value)} />
        <input type="text" aria-label={`${label}: number of the color`} className="input w-28" value={text} spellCheck={false} autoComplete="off" maxLength={7}
          onChange={e => { setText(e.target.value); if (isColor(e.target.value)) onChange(e.target.value.toLowerCase()); }} onBlur={() => setText(value)} />
      </div>
      {choices.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {choices.map(c => (
            <button key={c} type="button" className={`h-11 w-11 rounded-lg border-2 ${c === value ? 'border-blue-700 ring-2 ring-blue-300' : 'border-gray-300'}`} style={{ background: c }} aria-label={`${label}: ${c}`} aria-pressed={c === value} onClick={() => onChange(c)} />
          ))}
        </div>
      )}
    </div>
  );
}
