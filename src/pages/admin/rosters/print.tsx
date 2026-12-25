/**
 * Printing helpers shared by the sign-in sheets and the posters.
 *
 * A printable document is an element with PRINT_DOC_CLASS (hidden on screen
 * with `hidden print:block`). These rules keep everything else — the menu,
 * the page header, the controls — off the paper, turn the boxes around the
 * document into plain blocks so a long document can run over many pages, and
 * start each PRINT_PAGE_CLASS element on a new sheet.
 *
 * The rules using :has() are kept in their own block: a browser that does not
 * understand them skips that block and still honours the `print:` classes.
 */
export const PRINT_DOC_CLASS = 'schola-print-doc';
export const PRINT_PAGE_CLASS = 'schola-print-page';

function css(size: string, margin: string): string {
  return `
@media print {
  @page { size: ${size}; margin: ${margin}; }
  .${PRINT_DOC_CLASS} { color: #000 !important; background: #fff !important; }
  .${PRINT_DOC_CLASS} tr, .${PRINT_DOC_CLASS} .print-keep { break-inside: avoid; page-break-inside: avoid; }
  .${PRINT_DOC_CLASS} thead { display: table-header-group; }
  .${PRINT_PAGE_CLASS} { break-after: page; page-break-after: always; }
  .${PRINT_PAGE_CLASS}:last-child { break-after: auto; page-break-after: auto; }
}
@media print {
  html:has(.${PRINT_DOC_CLASS}), body:has(.${PRINT_DOC_CLASS}), body :has(.${PRINT_DOC_CLASS}) {
    display: block !important; position: static !important; float: none !important;
    width: auto !important; max-width: none !important;
    height: auto !important; min-height: 0 !important; max-height: none !important;
    overflow: visible !important; margin: 0 !important; padding: 0 !important;
    border: 0 !important; box-shadow: none !important; background: #fff !important; transform: none !important;
  }
  body *:not(.${PRINT_DOC_CLASS}):not(.${PRINT_DOC_CLASS} *):not(:has(.${PRINT_DOC_CLASS})) { display: none !important; }
}
`;
}

/** Render once next to a printable document. `size` is a CSS page size, e.g. "letter landscape". */
export function PrintStyles({ size, margin = '0.5in' }: { size: string; margin?: string }) {
  // `hidden` keeps it out of the page's spacing, which would push the title down; the styles still apply.
  return <style hidden>{css(size, margin)}</style>;
}

/** Opens the print window. False when this device would not start printing from a button. */
export function startPrint(): boolean {
  try {
    if (typeof window.print !== 'function') return false;
    window.print();
    return true;
  } catch {
    return false;
  }
}
