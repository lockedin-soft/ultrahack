import { useEffect, useRef, type RefObject } from 'react';
import { GitFork, ListChecks, Minimize2, Network, Radio, Siren } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { crisisPicture, type ReportStatus } from '@/dashboard/crisis-picture';
import { ElapsedCounter } from '@/incident/ElapsedCounter';
import { StateBadge } from '@/incident/IncidentHeader';
import { IncidentMap } from '@/incident/IncidentMap';
import type { IncidentMapData } from '@/incident/incident-map';
import { LevelBadge } from '@/incident/LevelBadge';
import { actionStatus, clockOf, seconds, waited, type Crisis } from '@/incident/model';
import { cn } from '@/lib/utils';
import { useReviews } from '@/incident/review-context';
import { SOURCE_ICON } from '@/incident/TimelineLog';
import { WallIncidentRow } from './WallIncidentRow';
import { WallStat } from './WallStat';
import { WallTile } from './WallTile';

/** How many of the newest facts the wall lists. The tile clips what does not fit. */
const FACTS = 12;
/** Incidents and facts logged this many seconds before the crisis clock are marked as new for the room. */
const RECENT = 15 * 60;

/** Asks the browser for full screen while the wall is open, and closes the wall when the user leaves full screen (Esc, F11). */
function useFullscreen(open: boolean, onExit: () => void) {
  const exit = useRef(onExit);
  useEffect(() => { exit.current = onExit; }, [onExit]);
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    let entered = false;
    const onChange = () => {
      if (document.fullscreenElement) entered = true;
      else if (entered) exit.current();
    };
    document.addEventListener('fullscreenchange', onChange);
    // Refused or unsupported full screen is fine: the wall still fills the window.
    if (!document.fullscreenElement && root.requestFullscreen) root.requestFullscreen().catch(() => undefined);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    };
  }, [open]);
}

/**
 * The wall view: the crisis's common operating picture for the control-room video wall.
 * Read-only tiles sized for reading from across the room, in full screen, with no app chrome.
 * Esc or Exit returns to the app where the user left it.
 */
export function WallView({ open, onClose, triggerRef, crisis, crisisMap, now, playing, live, reportMinute, reportStatus }: {
  open: boolean;
  onClose: () => void;
  /** The button that opened the wall. Focus returns to it on close. */
  triggerRef?: RefObject<HTMLButtonElement | null>;
  crisis: Crisis;
  crisisMap?: IncidentMapData;
  /** The crisis clock, in seconds after midnight. */
  now: number;
  /** Whether the crisis clock runs. */
  playing: boolean;
  /** Whether it runs at the speed of the wall clock. */
  live: boolean;
  reportMinute?: number;
  reportStatus: ReportStatus;
}) {
  useFullscreen(open, onClose);
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent variant="fullscreen" showCloseButton={false} className="font-display-scope"
        onCloseAutoFocus={(event) => { event.preventDefault(); triggerRef?.current?.focus(); }}>
        {crisisMap && (
          <WallBoard crisis={crisis} crisisMap={crisisMap} now={now} playing={playing} live={live}
            reportMinute={reportMinute} reportStatus={reportStatus} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function WallBoard({ crisis, crisisMap, now, playing, live, reportMinute, reportStatus, onClose }: {
  crisis: Crisis;
  crisisMap: IncidentMapData;
  now: number;
  playing: boolean;
  live: boolean;
  reportMinute?: number;
  reportStatus: ReportStatus;
  onClose: () => void;
}) {
  const { events, people } = useReviews();
  const { open, involved, conflicts, waiting, facts, kpi, phase } = crisisPicture({ crisis, crisisMap, now, reportMinute, reportStatus, events, people });
  const latest = facts.slice(-FACTS).reverse();
  const attention = conflicts.length + waiting.length;
  const isRecent = (at: string) => now - seconds(at) <= RECENT;
  /* What the room acts on first: impact on customers and the system, then the grid and the crisis, then the open work. */
  const kpis = [kpi.customers, kpi.loadShedding, kpi.peakMargin, kpi.offshore, kpi.assetsOut, kpi.openIncidents, kpi.attention];

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4 narrow:px-6 full:overflow-hidden full:px-8 full:py-6">
      <header className="flex shrink-0 flex-wrap items-center gap-x-8 gap-y-3">
        <div className="flex min-w-0 items-center gap-4">
          <LevelBadge level={crisis.level} size="lg" />
          <div className="grid min-w-0 gap-0.5">
            <DialogTitle className="font-heading text-display leading-tight font-semibold tracking-tight">{crisis.title}</DialogTitle>
            <DialogDescription className="truncate text-sm">Wall view · {crisis.location}</DialogDescription>
          </div>
        </div>
        {phase && (
          <p className="flex min-w-0 flex-1 basis-96 items-center gap-3 text-lg text-text-secondary">
            <StateBadge state={phase.state} />
            <span className="t text-muted-foreground">{phase.at}</span>
            <span className="line-clamp-2">{phase.text}</span>
          </p>
        )}
        <div className="ml-auto flex items-center gap-8">
          <div className="grid leading-tight">
            <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
              {playing && live && <Radio aria-hidden="true" className="size-4 text-primary" />}
              {playing && live ? 'Running live' : playing ? 'Replaying' : 'Paused at'}
            </span>
            <time className="t text-counter text-foreground">{clockOf(now)}</time>
          </div>
          <div className="grid leading-tight">
            <span className="text-sm text-muted-foreground">Since the crisis started</span>
            <ElapsedCounter seconds={now - seconds(crisis.start)} className="text-display text-text-secondary" />
          </div>
          <Button variant="outline" size="lg" onClick={onClose}>
            <Minimize2 />Exit<Kbd>Esc</Kbd>
          </Button>
        </div>
      </header>

      <dl className="grid shrink-0 grid-cols-2 gap-3 compact:grid-cols-4 full:grid-cols-7">
        {kpis.map((kpi) => <WallStat key={kpi.label} {...kpi} />)}
      </dl>

      <div className="grid gap-4 full:min-h-0 full:flex-1 full:grid-cols-[minmax(0,5fr)_minmax(0,3fr)_minmax(0,4fr)]">
        <WallTile icon={Siren} title="Incidents" aside={<span><span className="t text-foreground">{open.length}</span> open</span>}
          className="h-[--spacing(150)] full:h-auto">
          {open.length ? (
            <ul className="divide-y divide-border">
              {open.map((incident) => <li key={incident.id}><WallIncidentRow incident={incident} now={now} recent={RECENT} /></li>)}
            </ul>
          ) : <p className="px-4 py-4 text-base text-muted-foreground">No incident open at {clockOf(now)}.</p>}
        </WallTile>

        <WallTile icon={Network} title="Grid situation" aside={<span><span className="t text-foreground">{involved}</span> assets involved</span>}
          className="h-[--spacing(150)] full:h-auto">
          <IncidentMap data={crisisMap} label="Map of every asset involved in the crisis" />
        </WallTile>

        <div className="grid gap-4 full:min-h-0 full:grid-rows-2">
          <WallTile icon={ListChecks} title="Needs attention" aside={(
            <span>
              <span className={cn('t', conflicts.length ? 'text-iq-conflict' : 'text-foreground')}>{conflicts.length}</span> conflicts ·{' '}
              <span className={cn('t', waiting.length ? 'text-op-degraded-foreground' : 'text-foreground')}>{waiting.length}</span> actions
            </span>
          )} className="h-[--spacing(90)] full:h-auto">
            <ul className="divide-y divide-border">
              {conflicts.map(({ conflict, incident, reopened }) => (
                <li key={conflict.id} className="grid gap-0.5 px-4 py-2.5">
                  <span className="flex items-center gap-2 text-sm text-iq-conflict">
                    <GitFork aria-hidden="true" className="size-4 shrink-0" />
                    <span className="truncate">{reopened ? 'Reopened' : 'Conflict'} · {incident?.title ?? 'crisis-wide'}</span>
                  </span>
                  <span className="truncate text-base text-foreground">{conflict.subject}: {conflict.property.toLowerCase()}</span>
                  <span className="t truncate text-sm text-text-tertiary">{conflict.reports[0].value} vs {conflict.reports[1].value}</span>
                </li>
              ))}
              {waiting.map(({ action, incident }) => (
                <li key={action.id} className="grid gap-0.5 px-4 py-2.5">
                  <span className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Badge variant={actionStatus[action.status].badge} shape="square" size="tag">{actionStatus[action.status].label}</Badge>
                    <span className="truncate">{action.owner} · {waited(action.at, now)}</span>
                  </span>
                  <span className="line-clamp-2 text-base text-foreground">{action.title}</span>
                  {incident && <span className="truncate text-sm text-text-tertiary">{incident.title}</span>}
                </li>
              ))}
              {!attention && <li className="px-4 py-3 text-base text-muted-foreground">Nothing needs attention at {clockOf(now)}.</li>}
            </ul>
          </WallTile>

          <WallTile title="Latest facts" aside={<span><span className="t text-foreground">{facts.filter(({ at }) => isRecent(at)).length}</span> in the last 15 min · {facts.length} known</span>} className="h-[--spacing(90)] full:h-auto">
            <ol className="divide-y divide-border">
              {latest.map((entry) => {
                const Icon = SOURCE_ICON[entry.kind];
                const fresh = isRecent(entry.at);
                return (
                  <li key={entry.id} className={cn('relative grid grid-cols-[--spacing(14)_minmax(0,1fr)] gap-2 px-4 py-2.5', fresh && 'bg-primary/10')}>
                    {fresh && <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-primary" />}
                    <time className={cn('t text-base', fresh ? 'text-primary' : 'text-muted-foreground')}>{entry.at}</time>
                    <span className="grid gap-0.5">
                      <span className={cn('line-clamp-2 text-base', fresh ? 'text-foreground' : 'text-text-secondary')}>{entry.title}</span>
                      <span className="flex items-center gap-1.5 truncate text-sm text-muted-foreground">
                        <Icon aria-hidden="true" className="size-4 shrink-0" />{entry.source}
                      </span>
                    </span>
                  </li>
                );
              })}
              {!latest.length && (
                <li className="px-4 py-3 text-base text-muted-foreground">
                  {reportStatus === 'loading' ? 'Loading reports…' : reportStatus === 'unavailable' ? 'Reports are unavailable.' : 'No reports at this replay time.'}
                </li>
              )}
            </ol>
          </WallTile>
        </div>
      </div>
    </div>
  );
}
