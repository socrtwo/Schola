/** Hands a text file to the person's browser (or the desktop app) as a download. */
export function downloadText(fileName: string, text: string, mimeType = 'text/csv;charset=utf-8'): void {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke later: some browsers cancel the download if the address disappears at once.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
