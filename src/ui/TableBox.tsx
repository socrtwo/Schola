import { useLayoutEffect, useRef, type HTMLAttributes } from 'react';

/** The words of a column heading that are shown (not the ones only for screen readers). */
function headingText(th: Element): string {
  const copy = th.cloneNode(true) as Element;
  copy.querySelectorAll('.sr-only').forEach(e => e.remove());
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** Marks what each cell is, so the style sheet can show the row as a card. */
function describeCells(table: HTMLTableElement) {
  const headings: string[] = [];
  for (const th of table.tHead?.rows[0]?.cells ?? []) {
    for (let i = 0; i < th.colSpan; i += 1) headings.push(headingText(th));
  }
  const set = (e: Element, name: string, value: string | null) => {
    if (value === null) e.removeAttribute(name);
    else if (e.getAttribute(name) !== value) e.setAttribute(name, value);
  };
  // Some browsers stop treating a table as one when its layout changes; say it is.
  set(table, 'role', 'table');
  for (const group of [...table.tBodies, ...(table.tFoot ? [table.tFoot] : [])]) {
    set(group, 'role', 'rowgroup');
    for (const row of group.rows) {
      set(row, 'role', 'row');
      const cells = [...row.cells];
      // The cell that names the row; the first one when the table does not say.
      const name = cells.find(c => c.scope === 'row' || c.hasAttribute('data-main')) ?? cells[0];
      let column = 0;
      for (const cell of cells) {
        const main = cell === name;
        const label = cell.colSpan > 1 ? '' : headings[column] ?? '';
        column += cell.colSpan;
        set(cell, 'role', cell.tagName === 'TH' ? 'rowheader' : 'cell');
        set(cell, 'data-cell', main ? 'main' : label ? 'field' : 'wide');
        set(cell, 'data-label', main || !label ? null : label);
      }
    }
  }
}

const rootSize = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/**
 * The box around a wide table. Where the table fits, it is an ordinary table.
 * Where it does not (a phone, most tablets, or very large text), each row is
 * shown as a card with the column headings beside the values, so nobody has to
 * slide the table sideways to read a row or to reach its buttons.
 *
 * The row's name comes first on its card: the cell with `scope="row"`, or the
 * one marked `data-main`, or else the first one. Paper always gets the table. The styles are under
 * "Tables on small screens" in src/index.css.
 */
export function TableBox({ className = '', children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    /** How much room the table asked for when it did not fit, in rem (so it follows the text size). */
    let needed = 0;
    let frame = 0;

    const fit = () => {
      const table = el.querySelector<HTMLTableElement>(':scope > table');
      const room = el.clientWidth;
      if (!table || room === 0) return;
      if (el.hasAttribute('data-stacked')) {
        // Stay with cards until there is enough room again. Measuring the table
        // each time a row changes would make the page jump under the reader.
        if (room < needed * rootSize()) { describeCells(table); return; }
        el.removeAttribute('data-stacked');
      }
      if (table.offsetWidth <= room + 1) return;
      needed = table.offsetWidth / rootSize();
      describeCells(table);
      el.setAttribute('data-stacked', '');
    };

    fit();
    const rows = new MutationObserver(fit);
    rows.observe(el, { childList: true, subtree: true, characterData: true });
    // One frame later, so that changing the height here does not count as another resize.
    const later = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fit); };
    const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later);
    size?.observe(el);
    // The text gets a little wider when the page's own typeface arrives.
    let gone = false;
    void document.fonts?.ready.then(() => { if (!gone) later(); });
    return () => { gone = true; rows.disconnect(); size?.disconnect(); cancelAnimationFrame(frame); };
  }, []);

  return <div ref={box} className={`table-box overflow-x-auto ${className}`} {...rest}>{children}</div>;
}
