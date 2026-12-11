import { useSyncExternalStore } from 'react';
import { ArrowRight, CircleAlert, LoaderCircle, Maximize, Minimize, X } from 'lucide-react';
import { enterCrisisRoomFullscreen } from '@/app/workspace-copy';
import { Alert, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { IncidentMap } from '@/incident/IncidentMap';
import type { IncidentMapData } from '@/incident/incident-map';
import { actionStatus, clockOf, SEVERITY, stateTone, type Crisis } from '@/incident/model';
import type { ReportedAsset } from '@/map/reported-assets';
import { reportTime } from '@/map/winter-storm-facts';
import { Tip } from '@/navigation/Tip';
import { BriefHeadline } from './BriefHeadline';
import { ChangeStrip } from './ChangeStrip';
import { CrisisMetricStrip } from './CrisisMetricStrip';
import { CrisisPanel } from './CrisisPanel';
import { CRISIS_METRICS } from './crisis-metrics';
import { replayBrief } from './replay-brief';
import type { ReportStatus } from './types';

function subscribeFullscreen(listener: () => void) {
  document.addEventListener('fullscreenchange', listener);
  return () => document.removeEventListener('fullscreenchange', listener);
}

function isFullscreen() {
  return document.fullscreenElement === document.documentElement;
}

function CrisisRoomControls({ exitHref }: { exitHref: string }) {
  const fullscreen = useSyncExternalStore(subscribeFullscreen, isFullscreen);
  const closeLabel = fullscreen ? 'Exit fullscreen and return to dashboard' : 'Close Crisis room';

  return (
    <div className="col-start-2 row-start-1 flex items-center justify-self-end gap-2 narrow:col-start-3">
      {!fullscreen && document.fullscreenEnabled && (
        <Tip label="Enter fullscreen" side="bottom">
          <Button size="icon-sm" variant="outline" aria-label="Enter fullscreen" onClick={enterCrisisRoomFullscreen}>
            <Maximize />
          </Button>
        </Tip>
      )}
      <Tip label={closeLabel} side="bottom">
        <Button asChild size={fullscreen ? 'default' : 'icon-sm'} variant={fullscreen ? 'secondary' : 'outline'}>
          <a href={exitHref} aria-label={closeLabel}>{fullscreen ? <><Minimize />Exit fullscreen</> : <X />}</a>
        </Button>
      </Tip>
    </div>
  );
}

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
  onOpenIncident: (id: string) => void;
};

export function CrisisRoom({ crisis, now, map, assets, reportedOut, incidentStatus, historyStatus,
  assetStatus, exitHref, onOpenIncident }: CrisisRoomProps) {
  const brief = replayBrief(crisis, now);
  const statuses = [incidentStatus, assetStatus, historyStatus];
  const loading = statuses.includes('loading');
  const incomplete = statuses.includes('unavailable');
  const locations = [...map.stations, ...map.lines].flatMap(({ id, label }) => {
    const report = assets.get(id);
    return report ? [{ id, label, report }] : [];
  }).sort((a, b) => SEVERITY[a.report.state] - SEVERITY[b.report.state] || a.label.localeCompare(b.label));

  return (
    <main aria-labelledby="wall-brief" className="font-display-scope flex min-h-dvh min-w-0 flex-col gap-5 dashboard-dot-grid bg-background px-4 pb-6 narrow:px-8 full:px-10 wall:gap-6 wall:px-12">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-2 border-b py-4 narrow:grid-cols-[minmax(0,1fr)_auto_auto]">
        <p className="text-base font-medium tracking-wide uppercase wall:text-title">Axiom / Crisis room</p>
        <div className="col-span-2 flex flex-wrap items-baseline justify-end gap-x-5 text-right narrow:col-span-1 narrow:col-start-2 narrow:row-start-1">
          <p className="text-sm text-text-secondary wall:text-lg">
            Latest update <time className="t">{brief.changes[0]?.at ?? '—'}</time>
          </p>
          <p className="text-base wall:text-title"><span className="sr-only">Replay time </span><time className="t">{clockOf(now)}</time> CET</p>
        </div>
        <CrisisRoomControls exitHref={exitHref} />
      </header>
      <BriefHeadline id="wall-brief" headline={crisis.title} summary={brief.lead ?? ''} />
      {loading && <p role="status" className="flex items-center gap-2 text-sm text-text-secondary">
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />Loading replay reports…
      </p>}
      {incomplete && <Alert variant="degraded">
        <CircleAlert aria-hidden="true" />
        <AlertTitle>Some replay reports are unavailable.</AlertTitle>
      </Alert>}
      <CrisisMetricStrip metrics={CRISIS_METRICS} values={{
        incidents: incidentStatus === 'ready' ? brief.incidents : undefined,
        'assets-out': assetStatus === 'ready' && incidentStatus === 'ready' ? reportedOut : undefined,
        conflicts: historyStatus === 'ready' ? brief.conflicts : undefined,
        actions: incidentStatus === 'ready' ? brief.actions.length : undefined,
      }} />
      <div className="grid flex-1 items-stretch gap-5 full:grid-cols-3 wall:gap-6">
        <CrisisPanel title="Grid situation" contentClassName="flex flex-col">
          <div className="min-h-64 flex-1 overflow-hidden rounded-sm border">
            <IncidentMap data={map} compact countryOverview fitAssets label="Grid assets at the selected replay time" />
          </div>
        </CrisisPanel>
        <CrisisPanel title="Reported locations" footnote="Observation times · CET" contentClassName="full:[contain:size]">
          {locations.length ? (
            <div className="full:h-full full:overflow-y-auto" tabIndex={0} role="group" aria-label="Location reports">
              <table className="w-full table-fixed border-collapse text-left text-sm wall:text-lg">
                <thead className="bg-muted text-ui tracking-wide text-text-secondary uppercase full:sticky full:top-0">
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
        <CrisisPanel title="Response priorities" contentClassName="full:[contain:size]">
          {brief.actions.length ? (
            <ol tabIndex={0} aria-label="Open response actions" className="divide-y full:h-full full:overflow-y-auto">
              {brief.actions.map(({ action, incident }) => {
                const scope = incident?.title ?? (action.scope === 'crisis' ? 'Crisis-wide' : action.detail);
                const content = <>
                  <Badge shape="square" variant={actionStatus[action.status].badge}>{actionStatus[action.status].label}</Badge>
                  <span className="text-md font-medium wrap-anywhere wall:text-title">{action.title}</span>
                  <span className="flex items-start justify-between gap-2 text-ui text-text-secondary wall:text-base">
                    <span className="min-w-0 wrap-anywhere">{action.owner}{scope && ` · ${scope}`}</span>
                    {incident && <ArrowRight aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
                  </span>
                </>;
                return (
                  <li key={action.id} className="py-2 first:pt-0">
                    {incident ? (
                      <Pressable onClick={() => onOpenIncident(incident.id)}
                        className="grid w-full gap-1 rounded-sm py-1 text-left hover:bg-accent">
                        {content}
                      </Pressable>
                    ) : <div className="grid gap-1 py-1">{content}</div>}
                  </li>
                );
              })}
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
