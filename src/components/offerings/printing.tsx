/** Put this class on the one element that should appear on paper. */
export const PRINT_DOC = 'schola-print-doc';

/**
 * Makes "Print" produce only the element marked with `PRINT_DOC`.
 *
 * The application frame (menu, scrolling content area) is laid out for a
 * screen: left alone, it prints the menu and cuts the page off after one
 * sheet. While a printable screen is open these rules hide everything except
 * the document and let it run over as many sheets as it needs.
 *
 * `page` is an optional `@page` rule body, e.g. "size: letter portrait; margin: 0".
 */
export function PrintDocumentStyles({ page }: { page?: string }) {
  const doc = `.${PRINT_DOC}`;
  return (
    <style>{`
@media print {
  ${page ? `@page { ${page} }` : ''}
  html, body, #root { height: auto !important; overflow: visible !important; background: #fff !important; }
  /* Older browsers: hide everything else and lift the document to the top of the sheet. */
  body * { visibility: hidden !important; }
  ${doc}, ${doc} * { visibility: visible !important; }
  ${doc} { position: absolute; left: 0; top: 0; width: 100%; }
  aside { display: none !important; }
}
/* Current browsers: remove everything that is not the document, and undo the
   frame's fixed heights and scrolling so long documents continue on the next sheet. */
@supports selector(:has(*)) {
  @media print {
    body *:not(${doc}):not(${doc} *):not(:has(${doc})) { display: none !important; }
    body :has(${doc}) {
      display: block !important; position: static !important;
      width: auto !important; height: auto !important; min-height: 0 !important; max-height: none !important;
      overflow: visible !important; margin: 0 !important; padding: 0 !important;
      border: 0 !important; background: #fff !important; transform: none !important;
    }
    ${doc} { position: static; width: auto; }
  }
}
`}</style>
  );
}

/** Ask the device to print. Returns false when it has no print function (some embedded browsers). */
export function printNow(): boolean {
  if (typeof window === 'undefined' || typeof window.print !== 'function') return false;
  try {
    window.print();
    return true;
  } catch {
    return false;
  }
}
