/**
 * Hands a text file (e.g. a CSV export) to the browser to save. Returns false
 * when the device refused, so the screen can say the file was not made.
 * Whether the person then keeps the file is up to the browser, so screens
 * should say "your browser is saving …", not "saved".
 */
export function downloadTextFile(fileName: string, text: string, mimeType = 'text/csv;charset=utf-8'): boolean {
  try {
    if (typeof URL.createObjectURL !== 'function' || typeof document === 'undefined') return false;
    // A byte-order mark lets spreadsheet programs read accented letters correctly.
    const body = mimeType.startsWith('text/csv') && !text.startsWith('\uFEFF') ? `\uFEFF${text}` : text;
    const url = URL.createObjectURL(new Blob([body], { type: mimeType }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return true;
  } catch {
    return false;
  }
}
