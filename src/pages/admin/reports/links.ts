/** Addresses inside the Reports page, so that Back works and a report can be bookmarked. */
export const REPORTS = '/admin/reports';
export const reportLink = (id: string, term?: string) => `${REPORTS}?report=${encodeURIComponent(id)}${term ? `&term=${encodeURIComponent(term)}` : ''}`;
export const buildLink = (from = 'new') => `${REPORTS}?build=${encodeURIComponent(from)}`;
