/** Class that marks the one element on the page that is meant for paper. */
export const PRINT_DOC_CLASS = 'schola-print-doc';

/*
 * The document itself is shown and hidden with Tailwind `print:` classes, and
 * every other part of the screen that owns it is `print:hidden`. These rules
 * are a second line of defence for whatever surrounds the screen (menu, page
 * shell): everything that is not the document, or on the way down to it, is
 * kept off the paper, and the boxes around it are turned into plain blocks so
 * a long document can run over several pages instead of being cut off.
 *
 * The rules using `:has()` are kept in their own block: a browser that does
 * not understand them skips that block and still honours the `print:` classes.
 */
const CSS = `
@media print {
  .${PRINT_DOC_CLASS} { color: #000 !important; background: #fff !important; }
  .${PRINT_DOC_CLASS} tr, .${PRINT_DOC_CLASS} .print-keep { break-inside: avoid; page-break-inside: avoid; }
  .${PRINT_DOC_CLASS} thead { display: table-header-group; }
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

/** Render once next to a printable document (an element with `PRINT_DOC_CLASS`). */
export function PrintScope() {
  return <style>{CSS}</style>;
}
