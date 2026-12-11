import { ArrowLeft } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { IncidentMap } from '@/incident/IncidentMap';
import type { IncidentMapData } from '@/incident/incident-map';
import { actionStatus, clockOf, SEVERITY, stateTone, type Crisis } from '@/incident/model';
import type { ReportedAsset } from '@/map/reported-assets';
import { reportTime } from '@/map/winter-storm-facts';
import { BriefHeadline } from './BriefHeadline';
import { ChangeStrip } from './ChangeStrip';
import { CrisisMetricStrip } from './CrisisMetricStrip';
import { CrisisPanel } from './CrisisPanel';
import { CRISIS_METRICS } from './crisis-metrics';
import { replayBrief } from './replay-brief';
import type { ReportStatus } from './types';

type CrisisRoomProps = {
  crisis: Crisis;
  now: number;
  map: IncidentMapData;
  assets: ReadonlyMap<string, ReportedAsset>;
  reportedOut: number;
  incidentStatus: ReportStatus;
  historyStatus: ReportStatus;
  assetStatus: ReportStatus;
  exitHref: string;
};

export function CrisisRoom({ crisis, now, map, assets, reportedOut, incidentStatus, historyStatus, assetStatus, exitHref }: CrisisRoomProps) {
  const brief = replayBrief(crisis, now);
  const statuses = [incidentStatus, assetStatus, historyStatus];
  const loading = statuses.includes('loading');
  const incomplete = statuses.includes('unavailable');
  const locations = [...map.stations, ...map.lines].flatMap(({ id, label }) => {
    const report = assets.get(id);
    return report ? [{ id, label, report }] : [];
  }).sort((a, b) => SEVERITY[a.report.state] - SEVERITY[b.report.state] || a.label.localeCompare(b.label));

  return (
    <main aria-labelledby="wall-brief" className="font-display-scope flex min-h-dvh min-w-0 flex-col gap-5 bg-background px-4 pb-6 narrow:px-8 full:px-10 wall:gap-6 wall:px-12">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b py-4">
        <Button asChild size="sm" variant="outline"><a href={exitHref}><ArrowLeft />Dashboard</a></Button>
        <p className="text-base font-medium tracking-wide uppercase wall:text-title">Axiom / Crisis room</p>
        <div className="flex flex-wrap items-baseline gap-x-5 narrow:ml-auto">
          <p className="text-sm text-text-secondary wall:text-lg">
            Latest update <time className="t">{brief.changes[0]?.at ?? '—'}</time>
          </p>
          <p className="text-base wall:text-title">Replay <time className="t">{clockOf(now)}</time> CET</p>
        </div>
      </header>
      <BriefHeadline id="wall-brief" eyebrow="Replay briefing" headline={crisis.title} summary={brief.lead ?? ''} />
      {loading && <p role="status" className="text-sm text-text-secondary">Loading replay reports…</p>}
      {incomplete && <p role="status" className="text-sm text-text-secondary">Some replay reports are unavailable.</p>}
      <CrisisMetricStrip metrics={CRISIS_METRICS} values={{
        incidents: incidentStatus === 'ready' ? brief.incidents : undefined,
        'assets-out': assetStatus === 'ready' && incidentStatus === 'ready' ? reportedOut : undefined,
        conflicts: historyStatus === 'ready' ? brief.conflicts : undefined,
        actions: incidentStatus === 'ready' ? brief.actions.length : undefined,
      }} />
      <div className="grid flex-1 items-stretch gap-5 full:grid-cols-3 wall:gap-6">
        <CrisisPanel title="Grid situation" contentClassName="flex flex-col">
          <div className="min-h-64 flex-1 overflow-hidden rounded-sm border">
            <IncidentMap data={map} compact countryOverview label="Grid assets at the selected replay time" />
          </div>
        </CrisisPanel>
        <CrisisPanel title="Reported locations" footnote="Observation times · CET">
          {locations.length ? (
            <div className="full:max-h-64 full:overflow-y-auto wall:max-h-96" tabIndex={0} role="group" aria-label="Location reports">
              <table className="w-full table-fixed border-collapse text-left text-sm wall:text-lg">
                <thead className="bg-muted text-ui tracking-wide text-text-secondary uppercase">
                  <tr>
                    <th scope="col" className="w-5/12 p-2 font-medium">Location</th>
                    <th scope="col" className="p-2 font-medium">Status</th>
                    <th scope="col" className="w-14 p-2 text-right font-medium wall:w-16">At</th>
                  </tr>
                </thead>
                <tbody>
                  {locations.map(({ id, label, report }) => (
                    <tr key={id} className="border-b bg-muted/40">
                      <th scope="row" className="p-2 font-normal wrap-anywhere">{label}</th>
                      <td className={`p-2 wrap-anywhere ${stateTone[report.state].text}`}>{report.label}</td>
                      <td className="p-2 text-right"><time className="t text-text-secondary">{reportTime(report.observedAt)}</time></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="text-sm text-text-secondary">
            {assetStatus === 'loading' ? 'Loading locations…' : assetStatus === 'unavailable' ? 'Location reports are unavailable.' : 'No locations reported at this replay time.'}
          </p>}
        </CrisisPanel>
        <CrisisPanel title="Response priorities">
          {brief.actions.length ? (
            <ol tabIndex={0} aria-label="Open response actions" className="divide-y full:max-h-64 full:overflow-y-auto wall:max-h-96">
              {brief.actions.map(({ id, title, owner, status, detail }) => (
                <li key={id} className="grid gap-1 py-3 first:pt-0">
                  <Badge variant={actionStatus[status].badge}>{actionStatus[status].label}</Badge>
                  <p className="text-md font-medium wrap-anywhere wall:text-title">{title}</p>
                  <p className="text-ui text-text-secondary wall:text-base">{owner}{detail && ` · ${detail}`}</p>
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-text-secondary">
            {incidentStatus === 'loading' ? 'Loading actions…' : incidentStatus === 'unavailable' ? 'Action reports are unavailable.' : 'No open actions at this replay time.'}
          </p>}
        </CrisisPanel>
      </div>
      <CrisisPanel title="Significant changes">
        {brief.changes.length || historyStatus === 'ready' ? <ChangeStrip changes={brief.changes} />
          : <p className="text-sm text-text-secondary">
            {historyStatus === 'loading' ? 'Loading updates…' : 'Update history is unavailable.'}
          </p>}
      </CrisisPanel>
    </main>
  );
}
