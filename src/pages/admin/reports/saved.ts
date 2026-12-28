/** Reports people made and kept: who sees and who changes them. The database holds to the same rules. */
import { OPEN_ACCESS_USER_ID, type SignedInUser } from '../../../core/auth';
import type { SavedReport } from '../../../core/model';
import { readDefinition } from '../../../core/reports/definition';
import type { ReportDefinition } from '../../../core/reports/types';
import { can } from '../../../core/roles';

/** The account a new report belongs to; none on a device without accounts. */
export const ownerOf = (user: SignedInUser | null) => (!user || user.userId === OPEN_ACCESS_USER_ID ? null : user.userId);

const isMine = (r: SavedReport, user: SignedInUser | null) => !!user && r.ownerUserId === user.userId;
export const mayChange = (r: SavedReport, user: SignedInUser | null): boolean => isMine(r, user) || (!!user && can(user.roles, 'storage.manage'));
export const maySee = (r: SavedReport, user: SignedInUser | null): boolean => r.shared || mayChange(r, user);

/** Its parts, as far as this version of Schola knows them. */
export const partsOf = (r: SavedReport): ReportDefinition[] => r.parts.map(readDefinition).filter((p): p is ReportDefinition => p !== null);

/** Said under a kept report. Without accounts there is nobody to share with. */
export const whose = (r: SavedReport, user: SignedInUser | null): string => {
  if (!ownerOf(user)) return r.ownerName ? `Made by ${r.ownerName}` : '';
  const by = isMine(r, user) ? 'Yours' : r.ownerName ? `Made by ${r.ownerName}` : 'Made at the school';
  return `${by}, ${r.shared ? 'shared with everybody who sees reports' : 'not shared'}`;
};
