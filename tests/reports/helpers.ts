/** The demonstration school as a report context, and a short way to run definitions on it. */
import type { Settings } from '../../src/core/model';
import { viewerOf } from '../../src/core/reports/access';
import { ReportContext, type ReportRecords } from '../../src/core/reports/context';
import { EMPTY } from '../../src/core/reports/definition';
import { runReport } from '../../src/core/reports/run';
import { fieldCatalog } from '../../src/core/reports/subjects';
import type { ReportDefinition, SubjectKey, Viewer } from '../../src/core/reports/types';
import type { Role } from '../../src/core/roles';
import { buildDemoData } from '../../src/storage/demo';
import type { BackupCollections } from '../../src/core/backup';

export const TODAY = '2026-12-28';
export const MADE_AT = '2026-12-28T15:00:00.000Z';

export function demo(): BackupCollections {
  return buildDemoData({ today: TODAY } as Parameters<typeof buildDemoData>[0]);
}

export function contextOf(data: BackupCollections, roles: Role[] = ['admin'], today = TODAY): { cx: ReportContext; viewer: Viewer; settings: Settings | null } {
  const viewer = viewerOf(roles, false);
  const { settings: list, ...rest } = data;
  const settings = (list?.[0] as Settings | undefined) ?? null;
  return { cx: new ReportContext(rest as ReportRecords, settings, viewer, today), viewer, settings };
}

export const definition = (over: Partial<ReportDefinition> & { subject: SubjectKey }): ReportDefinition => ({ ...EMPTY, title: '', ...over });

export function run(def: Partial<ReportDefinition> & { subject: SubjectKey }, data: BackupCollections, roles: Role[] = ['admin'], today = TODAY) {
  const { cx, viewer, settings } = contextOf(data, roles, today);
  const out = runReport(definition(def), fieldCatalog(def.subject, settings, viewer), cx, MADE_AT);
  return { ...out, table: out.doc.sections[0].table, chart: out.doc.sections[0].charts?.[0], cx };
}
