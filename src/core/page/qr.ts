/** QR codes: a phone's camera opens the address. */
import qrcode from 'qrcode-generator';

/** Rows of '1' (dark) and '0'; null when there is nothing to put in, or too much. */
export function qrRows(text: string): string[] | null {
  const value = text.trim();
  if (!value) return null;
  try {
    // Level M still reads with a crease or a coffee stain over a seventh of it.
    const qr = qrcode(0, 'M');
    qr.addData(unescape(encodeURIComponent(value)));
    qr.make();
    const n = qr.getModuleCount();
    return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (qr.isDark(r, c) ? '1' : '0')).join(''));
  } catch {
    return null;
  }
}
