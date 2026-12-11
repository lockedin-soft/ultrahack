import type { Crisis, IncidentConflict, LogEntry } from '@/incident/model';
import type { gridSubjects } from '@/map/reported-assets';
import { reportCitation, reportSource, reportTime, sourceTime, type FactDetail, type FactEvidence, type FactValue } from '@/map/winter-storm-facts';
import { replaySourceKind, type SourceCitation } from './citations';
export type FactReport = {
  id: string;
  at: string;
  kind: LogEntry['kind'];
  source: string;
  message: string;
  reporter?: string;
  hidden?: boolean;
  citation?: SourceCitation;
};

const exerciseDate = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Europe/Brussels' });

function subjectLabel(report: FactEvidence, subjects: ReturnType<typeof gridSubjects>) {
  return subjects.get(report.subject_id)?.label ?? report.provenance.dashboard_figure?.label ??
    (report.subject_id.startsWith('crisis:') ? 'Crisis' : report.subject_id.startsWith('service_area:') ? 'Service area' : 'Grid asset');
}

function visibleClock(at: string, date: string) {
  const timestamp = Math.ceil(Date.parse(at) / 60_000) * 60_000;
  if (!Number.isFinite(timestamp) || exerciseDate.format(timestamp) !== date) return undefined;
  return reportTime(new Date(timestamp).toISOString());
}

function observedTime(report: FactEvidence) {
  const available = sourceTime(report);
  return available && Date.parse(available) > Date.parse(report.observed_at) ? available : report.observed_at;
}

export function valueText(value: FactValue) {
  if (value === null) return 'Unknown';
  return String(value).replaceAll('_', ' ');
}

export type ActivityFact = {
  id: string;
  title: string;
  subject: string;
  reports: FactReport[];
  conflicts: { openedAt: string; resolvedAt?: string; tripTimes?: [string, string] }[];
};

function reportKind(citation: SourceCitation | undefined): FactReport['kind'] {
  const locator = citation?.locator;
  return replaySourceKind(citation?.path) ?? (locator?.startsWith('/messages/') ? 'chat' : locator?.startsWith('mime:') ? 'email' : 'log');
}

export function activityFactsFromHistory(date: string, history: readonly FactDetail[], subjects: ReturnType<typeof gridSubjects>): ActivityFact[] {
  return history.flatMap((detail) => {
    const example = detail.evidence[0];
    if (!example) return [];
    const subject = subjectLabel(example, subjects);
    const property = example.property.replaceAll('_', ' ');
    const reports = detail.evidence.flatMap((report): FactReport[] => {
      const at = visibleClock(observedTime(report), date);
      if (!at) return [];
      const citation = reportCitation(report, at);
      return [{ id: report.id, at, kind: reportKind(citation), source: citation?.label ?? reportSource(report),
        reporter: citation?.reporter, message: citation?.quote ?? `${property} · ${valueText(report.value)}`,
        citation }];
    }).sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
    const conflicts = detail.conflicts.flatMap((conflict) => {
      const openedAt = visibleClock(conflict.observed_at, date);
      if (!openedAt) return [];
      const tripTimes: [string, string] | undefined = conflict.kind === 'trip_time'
        ? [reportTime(conflict.sides[0].observed_at), reportTime(conflict.sides[1].observed_at)] : undefined;
      return [{ openedAt, tripTimes, resolvedAt: conflict.resolution ? visibleClock(conflict.resolution.valid_at, date) : undefined }];
    });
    return [{ id: detail.factKey, title: `${subject} · ${property}`, subject, reports, conflicts }];
  });
}

export function withBackendReports(
  crisis: Crisis,
  history: readonly FactDetail[],
  subjects: ReturnType<typeof gridSubjects>,
  members: ReadonlyMap<string, ReadonlySet<string>>,
): Crisis {
  const log: { assetId?: string; entry: LogEntry }[] = [];
  const conflicts: { assetId?: string; conflict: IncidentConflict }[] = [];

  for (const detail of history) {
    for (const report of detail.evidence) {
      const at = visibleClock(observedTime(report), crisis.date);
      if (!at) continue;
      const subject = subjects.get(report.subject_id);
      const property = report.property.replaceAll('_', ' ');
      const citation = reportCitation(report, at);
      log.push({ assetId: subject?.id, entry: {
        id: report.id, at, title: `${subjectLabel(report, subjects)} · ${property} · ${valueText(report.value)}`,
        kind: reportKind(citation),
        original: report.provenance.citation?.quote,
        source: citation?.label ?? reportSource(report),
        citation,
      } });
    }
    for (const pair of detail.conflicts) {
      const openedAt = visibleClock(pair.observed_at, crisis.date);
      if (!openedAt) continue;
      const subject = subjects.get(pair.sides[0].subject_id);
      const toReport = (report: FactEvidence) => {
        const at = visibleClock(observedTime(report), crisis.date) ?? openedAt;
        const value = pair.kind === 'trip_time' ? reportTime(report.observed_at) : valueText(report.value);
        const citation = reportCitation(report, at);
        return { at, value, source: citation?.label ?? reportSource(report), citation };
      };
      conflicts.push({ assetId: subject?.id, conflict: {
        id: pair.id, subject: subjectLabel(pair.sides[0], subjects),
        property: pair.kind === 'trip_time' ? 'Trip time' : pair.sides[0].property.replaceAll('_', ' '),
        reports: [toReport(pair.sides[0]), toReport(pair.sides[1])], openedAt, backend: true,
        resolvedAt: pair.resolution ? visibleClock(pair.resolution.valid_at, crisis.date) : undefined,
        resolution: pair.resolution?.reason,
        resolvedBy: pair.resolution?.operator_id,
      } });
    }
  }

  log.sort((left, right) => left.entry.at.localeCompare(right.entry.at) || left.entry.id.localeCompare(right.entry.id));
  const linkedConflicts = new Set<string>();
  const incidents = crisis.incidents.map((incident) => {
    const assets = members.get(incident.id);
    const related = conflicts.filter(({ assetId }) => assetId && assets?.has(assetId)).map(({ conflict }) => conflict);
    related.forEach(({ id }) => linkedConflicts.add(id));
    const facts = log.filter(({ assetId }) => assetId && assets?.has(assetId)).map(({ entry }) => entry);
    return { ...incident, conflicts: related,
      log: [...incident.log, ...facts].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)) };
  });
  const allReports = new Map([...incidents.flatMap(({ log: entries }) => entries), ...log.map(({ entry }) => entry)]
    .map((entry) => [entry.id, entry]));
  return { ...crisis, incidents, log: [...allReports.values()].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)),
    conflicts: conflicts.map(({ conflict }) => conflict).filter(({ id }) => !linkedConflicts.has(id)) };
}
