import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CalendarClock, CloudSnow, GitFork, ListChecks, Mail, MessageCircle, MessageSquare, Megaphone, Minimize2, Network, Newspaper, Phone, Radio, Siren } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { DialogClose, DialogTitle } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { BelgiumMapSurface } from '@/map/BelgiumGridMap';
import { cn } from '@/lib/utils';
import { minutes } from '@/map/grid-adapter';
import type { Attention, Channel, FigureId, Incident, Milestone, WallPicture } from './model';
import './wall.css';

type PictureProps = { picture: WallPicture };
type ClockState = 'Running' | 'Replaying' | 'Paused' | 'Replay complete';
const figureGroups: { label: string; lead: boolean; figures: { id: FigureId; label: string }[] }[] = [
  {
    label: 'Headline figures', lead: true,
    figures: [
      { id: 'load', label: 'Load / evening peak' },
      { id: 'assets', label: 'Assets out' },
      { id: 'attention', label: 'Needs attention' },
    ],
  },
  {
    label: 'Supply and response', lead: false,
    figures: [
      { id: 'margin', label: 'Minimum margin' },
      { id: 'offshore', label: 'Offshore' },
      { id: 'imports', label: 'Imports' },
      { id: 'shedding', label: 'Load shedding' },
    ],
  },
];

function duration(start: string, end: string) {
  const elapsed = minutes(end) - minutes(start);
  const hours = Math.floor(elapsed / 60);
  return hours ? `${hours} h ${elapsed % 60} min` : `${elapsed} min`;
}

function Time({ picture, at }: PictureProps & { at: string }) {
  return <time dateTime={`${picture.scenario.date}T${at}:00${picture.scenario.offset}`}>{at}</time>;
}

function Blank({ children }: { children: ReactNode }) {
  return <p className="text-sm text-text-secondary">{children}</p>;
}

function Figures({ picture }: PictureProps) {
  return (
    <section aria-label="Key figures" className="wall-figures">
      {figureGroups.map(({ label, lead, figures }) => (
        <Card key={label} variant="strip" className={cn('border p-0', !lead && 'bg-background')}>
          <dl aria-label={label} className={cn(
            'grid flex-1 gap-px bg-border',
            lead ? 'grid-cols-3' : 'grid-cols-2 narrow:grid-cols-4',
          )}>
            {figures.map(({ id, label: figureLabel }) => {
              const figure = picture.figures[id];
              return (
                <div key={id} className={cn('min-w-0 px-2.5 py-2 narrow:px-3 full:px-4', lead ? 'bg-strip' : 'bg-background')}>
                  <dt className="text-ui font-medium text-text-secondary">{figure?.label ?? figureLabel}</dt>
                  <dd className="mt-1 grid min-w-0 gap-1">
                    {figure && 'amount' in figure ? (
                      <p className="leading-none">
                        <span className={cn(
                          'font-display font-semibold',
                          lead ? 'text-display full:text-counter' : 'text-title full:text-display',
                          id === 'assets' && figure.amount !== '0' && 'text-op-out-foreground',
                        )}>{figure.amount}</span>
                        {figure.unit && <> <span className="text-xs font-medium text-text-secondary narrow:text-ui">{figure.unit}</span></>}
                      </p>
                    ) : (
                      <p className={cn('text-base font-semibold', !figure && 'text-text-tertiary')}>{figure?.status ?? '—'}</p>
                    )}
                    {(figure?.detail || !figure) && <p className="text-xs text-text-tertiary">{figure?.detail ?? 'Awaiting report'}</p>}
                  </dd>
                </div>
              );
            })}
          </dl>
        </Card>
      ))}
    </section>
  );
}

const incidentTone = { Out: 'out', Earthed: 'out', 'N-0': 'degraded', Degraded: 'degraded', Restored: 'outline' } as const;

function IncidentBoard({ picture }: PictureProps) {
  if (!picture.incidents.length) return <Blank>No incidents logged yet.</Blank>;
  return <ul className="divide-y divide-border">
    {picture.incidents.map(({ id, name, state, detail, phase, since, stateAt }: Incident) => (
      <li data-wall-row key={id} className="grid min-w-0 gap-0.5 py-1.5 first:pt-0">
        <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5">
          <Badge shape="square" variant={incidentTone[state]}>{state}</Badge>
          <strong className="truncate text-base" title={`${id} ${name}`}>{id} <span className="font-medium">{name}</span></strong>
          <span className="text-xs text-text-secondary">{duration(since, state === 'Restored' ? stateAt : picture.now)}</span>
        </div>
        <p className="truncate text-sm text-text-secondary" title={phase.value}>{detail && <strong className="font-medium text-foreground" title={detail}>{detail} · </strong>}<Time picture={picture} at={phase.at} /> · {phase.value}</p>
      </li>
    ))}
  </ul>;
}

function Weather({ picture }: PictureProps) {
  return (
    <div className="grid gap-2">
      {picture.warning && <Badge shape="square" variant="outline"><CloudSnow data-icon="inline-start" />{picture.warning.value} · KMI</Badge>}
      <dl className="grid gap-2 mid:grid-cols-2">
        {Object.entries(picture.weather).map(([area, entry]) => (
          <div className="min-w-0" key={area}>
            <dt className="truncate font-medium">{area}</dt>
            <dd className="line-clamp-2 text-sm text-text-secondary" title={entry?.value}>
              {entry ? <>{entry.value} <span className="whitespace-nowrap">· <Time picture={picture} at={entry.at} /></span></> : 'Awaiting report'}
            </dd>
          </div>
        ))}
      </dl>
      {picture.weatherBulletin && <p className="truncate text-xs text-text-secondary" title={picture.weatherBulletin.value}>
        <Time picture={picture} at={picture.weatherBulletin.at} /> · <span lang="nl">{picture.weatherBulletin.value}</span>
      </p>}
    </div>
  );
}

function GridMap({ picture }: PictureProps) {
  const { highlights, lines, markers } = picture.map;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="min-h-64 flex-1 full:min-h-0">
        <BelgiumMapSurface lines={lines} markers={markers} readOnly />
      </div>
      {highlights.length > 0 && <ul aria-label="Abnormal assets" className="flex flex-wrap gap-1">
        {highlights.map(({ id, label, status }) => (
          <li key={id}><Badge shape="square" variant={status === 'alarm' ? 'out' : 'degraded'}>{label}</Badge></li>
        ))}
      </ul>}
    </div>
  );
}

const groups: Attention['value']['group'][] = ['Waiting on us', 'Conflicts', 'Open actions'];

function AttentionList({ picture }: PictureProps) {
  if (!picture.attention.length && !picture.recentWaits.length) return <Blank>No items need attention.</Blank>;
  return <div className="grid gap-1.5">
    {groups.map((group) => {
      const entries = picture.attention.filter((item) => item.value.group === group);
      if (!entries.length) return null;
      return <div key={group}>
        <h3 className={cn('flex items-center gap-1 text-xs font-semibold', group === 'Conflicts' && 'text-iq-conflict')}>
          {group === 'Conflicts' && <GitFork className="size-3" />}{group}
        </h3>
        <ul className="grid gap-0.5">
          {entries.map(({ at, value }) => (
            <li data-wall-row className="flex min-w-0 gap-2 text-xs" key={`${at}:${value.text}`}>
              <span className="truncate" title={value.text}>{value.owner && <strong>{value.owner} · </strong>}{value.text}</span>
              <span className="ml-auto shrink-0 text-text-secondary">{value.status && <>{value.status} · </>}{duration(at, picture.now)}</span>
            </li>
          ))}

        </ul>
      </div>;
    })}
    {picture.recentWaits.length > 0 && <div>
      <h3 className="text-xs font-semibold">Recently notified</h3>
      <ul className="grid gap-0.5">
        {picture.recentWaits.map(({ at, value }) => (
          <li data-wall-row className="text-pretty text-xs text-text-secondary" key={value.text}>
            {value.text}. Wait began <Time picture={picture} at={value.since} /> · <span className="whitespace-nowrap">notified <Time picture={picture} at={at} /></span>.
          </li>
        ))}
      </ul>
    </div>}
  </div>;
}

function OutdatedList({ picture }: PictureProps) {
  if (!picture.outdated.length) return <Blank>No outdated values reported outside.</Blank>;
  const subjects = [...new Set(picture.outdated.map(({ value }) => value.subject))];
  return <ul className="grid gap-1.5">
    {subjects.map((subject) => {
      const rows = picture.outdated.filter(({ value }) => value.subject === subject);
      const { wrong, right, note } = rows[0].value;
      return <li key={subject} className="min-w-0">
        <p className="text-sm font-semibold text-iq-conflict">
          {subject} · {right ? <><span className="whitespace-nowrap">{right}</span> <span className="font-normal">was <s>{wrong}</s></span></> : wrong}
        </p>
        <p className="line-clamp-2 text-xs text-text-secondary">
          {rows.map(({ at, value }, i) => <span key={value.recipient}>{i > 0 && ' · '}{value.recipient} <Time picture={picture} at={at} /></span>)}
        </p>
        {note && <p className="truncate text-xs text-iq-conflict" title={note}>{note}</p>}
      </li>;
    })}
  </ul>;
}

const channelIcon = { Teams: MessageSquare, WhatsApp: MessageCircle, 'E-mail': Mail, Call: Phone, Press: Newspaper, Social: Radio } satisfies Record<Channel, typeof Mail>;
function Messages({ picture }: PictureProps) {
  if (!picture.messages.length) return <Blank>No messages received yet.</Blank>;
  const recent = picture.messages.filter(({ at }) => minutes(picture.now) - minutes(at) <= 15);
  const earlier = picture.messages.slice(recent.length);

  return <div className="grid gap-1">
    {[{ label: 'Last 15 min', rows: recent }, { label: 'Earlier', rows: earlier }]
      .filter(({ rows }) => rows.length > 0).map(({ label, rows }) => (
        <div key={label}>
          <h3 className="text-xs font-semibold text-text-secondary">{label}</h3>
          <ul className="grid gap-0.5">
            {rows.map(({ at, value }, i) => {
              const Icon = channelIcon[value.channel];
              return <li data-wall-row key={`${at}:${i}`} className="flex min-w-0 items-center gap-1.5 text-xs">
                <span className="text-text-secondary"><Time picture={picture} at={at} /></span>
                <span role="img" aria-label={value.channel} title={value.channel}><Icon className="size-3.5 text-text-secondary" /></span>
                <span className="min-w-0 flex-1 truncate" lang={value.lang} title={value.text}>{value.text}</span>
                <span className="text-xs text-text-secondary">{value.lang.toUpperCase()}</span>
              </li>;
            })}
          </ul>
        </div>
      ))}
  </div>;
}

function NextMilestone({ picture }: PictureProps) {
  return picture.next
    ? <>{picture.next.value.label} <Time picture={picture} at={picture.next.at} /> · in {duration(picture.now, picture.next.at)}</>
    : <>No further milestones</>;
}

function Timeline({ picture }: PictureProps) {
  const { start, end } = picture.scenario;
  const latest = picture.milestones.at(-1);
  const position = (time: string) => `${100 * (minutes(time) - minutes(start)) / (minutes(end) - minutes(start))}%`;
  const ticks = [...picture.milestones.map((entry) => ({ entry, next: false })), ...(picture.next ? [{ entry: picture.next, next: true }] : [])];
  const lanes: { kinds: Milestone['value']['kind'][]; label: string }[] = [
    { kinds: ['Briefing', 'Handover'], label: 'Briefings' },
    { kinds: ['EECOMM'], label: 'EECOMM' },
    { kinds: ['Press'], label: 'Press' },
    { kinds: ['NCCN'], label: 'NCCN' },
  ];
  return <div className="grid gap-1.5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
      <span className="text-text-secondary"><Time picture={picture} at={start} />–<Time picture={picture} at={end} /> · Europe/Brussels</span>
      <span className="font-semibold"><NextMilestone picture={picture} /></span>
    </div>
    <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 text-xs text-text-secondary">
      {lanes.map(({ kinds, label }) => (
        <div key={label} className="contents">
          <span>{label}</span>
          <div className="relative h-4 border-b border-line-strong">
            <ol aria-label={label}>
              {ticks.filter(({ entry }) => kinds.includes(entry.value.kind)).map(({ entry: { at, value }, next }) => (
                <li key={`${at}:${value.label}`} className={cn('absolute bottom-0 h-2 w-0 border-l border-text-secondary', next && 'border-dashed border-foreground')}
                  style={{ left: position(at) }} title={`${at} · ${value.label}`}>
                  <span className="sr-only"><Time picture={picture} at={at} /> {value.label}{next && ' (next)'}</span>
                </li>
              ))}
            </ol>
            <span aria-hidden="true" className="absolute inset-y-0 border-l-2 border-foreground" style={{ left: position(picture.now) }} />
          </div>
        </div>
      ))}
    </div>
    <div className="flex flex-wrap justify-between gap-x-3 text-xs text-text-secondary">
      <span>{latest ? <>Latest · {latest.value.label} <Time picture={picture} at={latest.at} /></> : 'No past milestones'}</span>
      <span className="font-semibold text-foreground">Now <Time picture={picture} at={picture.now} /></span>
    </div>
  </div>;
}

const tileGroups = [
  {
    column: 'incidents',
    tiles: [{ id: 'incidents', title: 'Incidents', Icon: Siren, Body: IncidentBoard, weight: 'grow' }],
  },
  {
    column: 'attention',
    tiles: [
      { id: 'attention', title: 'Needs attention', Icon: ListChecks, Body: AttentionList, weight: 'natural' },
      { id: 'outdated', title: 'Outdated outside', Icon: GitFork, Body: OutdatedList, weight: 'natural' },
      { id: 'messages', title: 'Latest messages', Icon: Megaphone, Body: Messages, weight: 'grow' },
    ],
  },
  {
    column: 'grid',
    tiles: [
      { id: 'weather', title: 'Weather & alerts', Icon: CloudSnow, Body: Weather, weight: 'natural' },
      { id: 'map', title: 'Grid map', Icon: Network, Body: GridMap, weight: 'grow' },
    ],
  },
] as const;
const footer = [{ id: 'timeline', title: 'Crisis timeline', Icon: CalendarClock, Body: Timeline, weight: 'natural' }] as const;
type Tile = (typeof tileGroups)[number]['tiles'][number] | (typeof footer)[number];

function WallTile({ tile: { id, title, Body, Icon, weight }, picture, wide = false }: PictureProps & { tile: Tile; wide?: boolean }) {
  const titleId = useId();
  const body = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLParagraphElement>(null);
  const [outside, setOutside] = useState(0);

  useLayoutEffect(() => {
    const content = body.current;
    const remainder = marker.current;
    if (!content || !remainder) return;

    const update = () => {
      if (getComputedStyle(content).overflowY !== 'clip') {
        setOutside(0);
        return;
      }
      const bottom = content.getBoundingClientRect().bottom;
      const rowBottoms = [...content.querySelectorAll('[data-wall-row]')].map((row) => row.getBoundingClientRect().bottom);
      const markerTop = remainder.getBoundingClientRect().top;
      setOutside(rowBottoms.some((edge) => edge > bottom + 1)
        ? rowBottoms.filter((edge) => edge > markerTop + 1).length
        : 0);
    };

    const observer = new ResizeObserver(update);
    observer.observe(content);
    update();
    return () => observer.disconnect();
  }, [picture]);
  return <section aria-labelledby={titleId} className={cn('wall-tile', wide && 'wall-wide')} data-tile={id} data-weight={weight}>
    <Card size="sm" className="h-full min-h-0 gap-2">
      <CardHeader>
        <h2 id={titleId} className={cn('flex items-center gap-2 font-heading font-normal',
                id === 'incidents' || id === 'attention' ? 'text-xl' : 'text-md text-text-secondary')}>
          <Icon className="size-4 text-text-secondary" aria-hidden="true" />{title}
        </h2>
      </CardHeader>
      <div className="relative min-h-0 flex-1">
        <CardContent ref={body} className="wall-tile-body h-full">
          <Body picture={picture} />
        </CardContent>
        <p ref={marker} className={cn('absolute inset-x-0 bottom-0 bg-card px-3 py-1 text-xs text-text-secondary', !outside && 'invisible')}
          aria-hidden={outside === 0}>
          {outside} more {outside === 1 ? 'row' : 'rows'}
        </p>
      </div>
    </Card>
  </section>;
}

export function WallPictureView({ picture, state }: PictureProps & { state: ClockState }) {
  return <div className="wall-picture font-sans tabular-nums">
    <header className="wall-header sticky top-0 z-(--z-sticky) flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b bg-background py-2">
      <div className="min-w-0">
        <DialogTitle className="truncate text-title full:text-display">{picture.scenario.name}</DialogTitle>
        <p className="truncate text-sm text-text-secondary">{picture.scenario.id} · <time dateTime={picture.scenario.date}>{picture.scenario.dateLabel}</time></p>
      </div>
      <div className="order-last flex w-full flex-wrap items-center gap-x-5 gap-y-1 narrow:order-none narrow:w-auto">
        <div className="flex items-center gap-2">
          <span className="font-display text-title font-semibold full:text-display"><Time picture={picture} at={picture.now} /></span>
          <span className="text-xs text-text-secondary"><span className="block font-semibold text-foreground">{state}</span>{duration(picture.scenario.start, picture.now)} elapsed</span>
        </div>
        <p className="flex items-start gap-1.5 text-sm text-text-secondary">
          <CalendarClock className="mt-0.5 size-4 shrink-0" /><span><strong className="text-foreground">Next</strong> · <NextMilestone picture={picture} /></span>
        </p>
      </div>
      <DialogClose asChild><Button variant="outline" size="xl"><Minimize2 data-icon="inline-start" />Exit <Kbd>Esc</Kbd></Button></DialogClose>
    </header>
    <Figures picture={picture} />
    <div className="wall-tiles">
      {tileGroups.map(({ column, tiles }) => (
        <div className="wall-column" data-column={column} key={column}>
          {tiles.map((tile) => <WallTile key={tile.id} tile={tile} picture={picture} />)}
        </div>
      ))}
      {footer.map((tile) => <WallTile key={tile.id} tile={tile} picture={picture} wide />)}
    </div>
  </div>;
}
