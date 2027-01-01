/** Links in emails to the school's website. */
export const LEAVE_PATH = 'leave-list';

/** Only a page on a public website; written so that "#/page" can follow. */
export function siteAddress(url: string | null | undefined): string | null {
  try {
    const u = new URL((url ?? '').trim());
    if (u.protocol !== 'https:' || /^(localhost|127\.|\[|0\.0\.0\.0)/i.test(u.host)) return null;
    return `${u.origin}${u.pathname}`;
  } catch {
    return null;
  }
}

export const leaveLink = (siteUrl: string, token: string): string => `${siteUrl}#/${LEAVE_PATH}/${encodeURIComponent(token)}`;
