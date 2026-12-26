/** Up, down, change and remove buttons for one entry of an ordered list. */
import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react';

export function ListActions({ name, first, last, onMove, onEdit, onRemove }: {
  name: string; first: boolean; last: boolean; onMove: (by: -1 | 1) => void; onEdit: () => void; onRemove: () => void;
}) {
  const hidden = <span className="sr-only">: {name}</span>;
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn-secondary" disabled={first} onClick={() => onMove(-1)}><ArrowUp className="w-5 h-5" aria-hidden="true" />Up{hidden}</button>
      <button type="button" className="btn-secondary" disabled={last} onClick={() => onMove(1)}><ArrowDown className="w-5 h-5" aria-hidden="true" />Down{hidden}</button>
      <button type="button" className="btn-secondary" onClick={onEdit}><Pencil className="w-5 h-5" aria-hidden="true" />Change{hidden}</button>
      <button type="button" className="btn-secondary" onClick={onRemove}><Trash2 className="w-5 h-5" aria-hidden="true" />Remove{hidden}</button>
    </div>
  );
}
