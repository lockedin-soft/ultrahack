import { CloudSnow, Monitor, Wind } from 'lucide-react';
import { memo, useMemo, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { clockOf, known, phaseAt, type Crisis } from '@/incident/model';
import type { GridData } from '@/map/grid-adapter';
import { WallMap } from './WallMap';
import { wallAssets, wallSnapshot, type WallState } from './snapshot';
import './wall.css';

export const WALL_HASH = '#/wall';

const badges = {
  Out: 'out', 'N-0': 'degraded', Earthed: 'outline', 'At risk': 'outline', Restored: 'outline', Planned: 'outline',
} as const satisfies Record<WallState, string>;

function Panel({ title, detail, children }: { title: string; detail?: ReactNode; children: ReactNode }) {
  return (
    <section className="cop-panel">
      <div className="cop-heading flex flex-wrap items-baseline justify-between gap-x-2">
        <h2>{title}</h2>{detail}
      </div>
      {children}
    </section>
  );
}

function Update({ at, source, children }: { at?: string; source?: string; children: ReactNode }) {
  return (
    <li className="cop-update">
      {(at || source) && <div className="flex flex-wrap gap-x-2 text-xs text-text-secondary">
        {at && <time className="t text-foreground">{at}</time>}{source && <span>{source}</span>}
      </div>}
      <div>{children}</div>
    </li>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-text-secondary">{children}</p>;
}

const WallPicture = memo(function WallPicture({ crisis, second, grid }: { crisis: Crisis; second: number; grid: GridData }) {
  const now = Math.floor(second / 60) * 60;
  const assets = useMemo(() => wallAssets(grid, crisis.scenarioId, now), [grid, crisis.scenarioId, now]);
  const data = useMemo(() => wallSnapshot(crisis, now), [crisis, now]);
  const offshore = crisis.incidents.find(({ id }) => id === 'offshore');

  return (
    <>
      <div className="cop-body">
        <aside className="cop-rail" aria-label="System and weather">
          <Panel title="System adequacy">
            <dl className="cop-metrics">
              {data.kpis.map(({ label, value, detail, warning }) => (
                <div key={label} className="cop-metric">
                  <dt>{label}</dt>
                  <dd className={value ? `t text-lg font-semibold ${warning ? 'text-op-degraded-foreground' : ''}` : 'text-sm text-text-secondary'}>
                    {value ?? 'Awaiting report'}
                  </dd>
                  {detail && <dd className="text-xs text-text-secondary">{detail}</dd>}
                </div>
              ))}
            </dl>
          </Panel>
          <Panel title="Weather & alerts">
            <ul className="cop-feed">
              <li className="flex items-start gap-2"><Wind className="size-4 shrink-0 text-op-degraded-foreground" />
                <div><strong>Code orange · coast</strong><p className="text-text-secondary">High wind{offshore && known('14:05', now) ? ' · gusts of 31 m/s reported' : ''}</p></div>
              </li>
              <li className="flex items-start gap-2"><CloudSnow className="size-4 shrink-0 text-op-degraded-foreground" />
                <div><strong>Code orange · Ardennes</strong><p className="text-text-secondary">Freezing rain and icing</p></div>
              </li>
            </ul>
          </Panel>
        </aside>

        <section className="cop-panel cop-map" aria-labelledby="cop-map-title">
          <div className="cop-map-heading">
            <h2 id="cop-map-title">Belgium transmission grid</h2>
            <p className="text-xs text-text-secondary">380 / 220 / 150 kV</p>
          </div>
          <WallMap grid={grid} assets={assets} />
          <ul className="cop-legend" aria-label="Grid map legend">
            <li><span className="cop-swatch" data-state="out" />Out</li>
            <li><span className="cop-swatch" data-state="n0" />N-0</li>
            <li><span className="cop-swatch" data-state="earthed" />Earthed</li>
            <li><span className="cop-swatch" />Grid</li>
          </ul>
        </section>

        <aside className="cop-rail" aria-label="Incidents and decisions">
          <Panel title="Incident board">
            {assets.length ? (
              <table className="cop-assets">
                <thead><tr>{['Asset', 'State', 'ETA', 'Owner'].map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
                <tbody>
                  {assets.map(({ id, label, state, eta, owner }) => (
                    <tr key={id}>
                      <th scope="row">{label.replace(/ \d+ kV$/, '')}</th>
                      <td><Badge shape="square" variant={badges[state]} className={state === 'Earthed' ? 'cop-earthed' : ''}>{state}</Badge></td>
                      <td className="t">{eta ?? <span aria-label="ETA unreported">—</span>}</td>
                      <td>{owner ?? <span aria-label="Owner unreported">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <Empty>No grid incidents reported.</Empty>}
          </Panel>
          <Panel title="Actions & decisions">
            {data.decision && <p className="cop-decision"><span>Load shedding</span><strong>{data.decision === 'prepared' ? 'Prepare only' : data.decision === 'none' ? 'Inactive' : 'Released'}</strong></p>}
            {data.actions.length ? <ul className="cop-feed">
              {data.actions.map(({ id, owner, title, at }) => <Update key={id} source={owner} at={at}>{title}</Update>)}
            </ul> : <Empty>No open actions.</Empty>}
          </Panel>
        </aside>
      </div>

      <div className="cop-footer">
        <Panel title="Crisis timeline" detail={<time className="t text-title font-semibold leading-none">{clockOf(second, true)}</time>}>
          <ol className="cop-feed">{data.timeline.map(({ at, text }) => <Update key={at} at={at}>{text}</Update>)}</ol>
        </Panel>
        <Panel title="Next briefing">
          {data.briefing
            ? <><time className="t text-display font-semibold">{data.briefing}</time><p className="text-sm text-text-secondary">Main crisis room · Brussels time</p></>
            : <Empty>No upcoming briefing announced.</Empty>}
          {data.handover && <p className="mt-2 text-sm"><time className="t font-semibold">{data.handover}</time> · Night shift handover</p>}
        </Panel>
        <Panel title="Comms & press feed">
          <ul className="cop-feed">
            {data.comms && <Update source={`${data.comms.by} → ${data.comms.to}`} at={data.comms.at}>{data.comms.title}</Update>}
            {data.press && <Update source={`Media report · ${data.press.sender || data.press.channel}`} at={data.press.time}>{data.press.text.split('\n')[0]}</Update>}
          </ul>
          {!data.comms && !data.press && <Empty>No published updates yet.</Empty>}
        </Panel>
        <Panel title="Corrections">
          <p className="text-sm text-iq-conflict">{data.openCorrections} {data.openCorrections === 1 ? 'report' : 'reports'} in dispute</p>
          {data.corrections.length ? <ul className="cop-feed">
            {data.corrections.map(({ id, subject, resolution, resolvedAt }) => <Update key={id} source={subject} at={resolvedAt}>{resolution}</Update>)}
          </ul> : <Empty>No confirmed corrections yet.</Empty>}
        </Panel>
      </div>
    </>
  );
});

export function WallDisplay({ crisis, now, playing, grid }: { crisis: Crisis; now: number; playing: boolean; grid: GridData }) {
  const minute = Math.floor(now / 60) * 60;
  const phase = phaseAt(crisis.phases, minute);
  return (
    <main className="cop-wall font-display-scope" aria-labelledby="cop-title">
      <header className="cop-header">
        <div>
          <h1 id="cop-title" className="text-display font-semibold tracking-tighter">Common operating picture</h1>
          <p className="text-sm text-text-secondary">{crisis.title} · CCP / CCI / CCC / regional cells</p>
        </div>
        <p className="cop-situation text-sm">{phase?.text}</p>
        <div className="cop-clock">
          <p className="flex items-center gap-2 text-xs text-text-secondary"><Monitor className="size-4" /> Exercise {playing ? 'replay' : 'paused'}</p>
          <p className="text-xs text-text-secondary">Brussels · {new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: crisis.timeZone }).format(new Date(crisis.date))}</p>
        </div>
      </header>
      <WallPicture crisis={crisis} second={Math.floor(now)} grid={grid} />
    </main>
  );
}
