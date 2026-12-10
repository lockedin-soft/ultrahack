import { useId, type ReactNode } from 'react';
import { CalendarClock, CloudSnow, GitFork, ListChecks, Mail, MessageCircle, MessageSquare, Megaphone, Minimize2, Network, Newspaper, Phone, Radio, Siren } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { DialogClose, DialogTitle } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { IncidentMap } from '@/incident/IncidentMap';
import { cn } from '@/lib/utils';
import { minutes } from '@/map/grid-adapter';
import type { Attention, Channel, FigureId, Incident, Milestone, WallPicture } from './model';
import './wall.css';

type PictureProps = { picture: WallPicture };
type ClockState = 'Running' | 'Replaying' | 'Paused';
const figures: { id: FigureId; label: string }[] = [
  { id: 'load', label: 'Load / evening peak' },
  { id: 'margin', label: 'Minimum margin' },
  { id: 'offshore', label: 'Offshore' },
  { id: 'imports', label: 'Imports' },
  { id: 'shedding', label: 'Load shedding' },
  { id: 'assets', label: 'Assets out' },
  { id: 'attention', label: 'Needs attention' },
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
    <dl aria-label="Key figures" className="grid grid-cols-2 gap-2 narrow:grid-cols-4 full:grid-cols-7">
      {figures.map(({ id, label }) => {
        const figure = picture.figures[id];
        return (
          <Card key={id} size="sm" className="min-w-0">
            <CardContent className="grid min-w-0 gap-1">
              <dt className="truncate text-sm font-medium text-text-secondary" title={label}>{label}</dt>
              <dd className="min-w-0">
                <p className="truncate font-heading text-title font-semibold full:text-display" title={figure?.headline}>{figure?.headline ?? '—'}</p>
                <p className="truncate text-xs text-text-secondary" title={figure?.detail}>{figure?.detail ?? 'Awaiting report'}</p>
              </dd>
            </CardContent>
          </Card>
        );
      })}
    </dl>
  );
}

const incidentTone = { Out: 'out', Earthed: 'out', 'N-0': 'degraded', Degraded: 'degraded', Restored: 'outline' } as const;

function IncidentBoard({ picture }: PictureProps) {
  if (!picture.incidents.length) return <Blank>No incidents logged yet.</Blank>;
  return <ul className="divide-y divide-border">
    {picture.incidents.map(({ id, name, state, detail, phase, since, stateAt }: Incident) => (
      <li key={id} className="grid min-w-0 gap-0.5 py-1.5 first:pt-0">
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
  const marks = [...picture.map.lines, ...picture.map.stations].map(({ id, label, state }) => ({ id, label, state }));
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="min-h-64 flex-1 full:min-h-0">
        <IncidentMap data={picture.map} compact legend={false} showLineLabels label="Belgian high-voltage grid" />
      </div>
      {marks.length > 0 && <ul aria-label="Abnormal assets" className="flex flex-wrap gap-1">
        {marks.map(({ id, label, state }) => (
          <li key={id}><Badge shape="square" variant={state === 'out' ? 'out' : 'degraded'}>{label}</Badge></li>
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
      const recent = group === 'Waiting on us' ? picture.recentWaits : [];
      if (!entries.length && !recent.length) return null;
      return <div key={group}>
        <h3 className={cn('flex items-center gap-1 text-xs font-semibold', group === 'Conflicts' && 'text-iq-conflict')}>
          {group === 'Conflicts' && <GitFork className="size-3" />}{group}
        </h3>
        <ul className="grid gap-0.5">
          {entries.map(({ at, value }) => (
            <li className="flex min-w-0 gap-2 text-xs" key={`${at}:${value.text}`}>
              <span className="truncate" title={value.text}>{value.owner && <strong>{value.owner} · </strong>}{value.text}</span>
              <span className="ml-auto shrink-0 text-text-secondary">{value.status && <>{value.status} · </>}{duration(at, picture.now)}</span>
            </li>
          ))}
          {recent.map(({ at, value }) => <li className="line-clamp-2 text-xs text-text-secondary" key={value.text}>
            {value.text}. Wait began <Time picture={picture} at={value.since} /> · notified <Time picture={picture} at={at} />.
          </li>)}
        </ul>
      </div>;
    })}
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
        <p className="truncate text-sm font-semibold text-iq-conflict" title={`${subject} · ${wrong} → ${right ?? 'Awaiting correction'}`}>
          {subject} · <s>{wrong}</s>{right && <> → {right}</>}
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
  return <ul className="grid gap-0.5">
    {picture.messages.map(({ at, value }, i) => {
      const Icon = channelIcon[value.channel];
      return <li key={`${at}:${i}`} className="flex min-w-0 items-center gap-1.5 text-xs">
        <span className="text-text-secondary"><Time picture={picture} at={at} /></span>
        <span role="img" aria-label={value.channel} title={value.channel}><Icon className="size-3.5 text-text-secondary" /></span>
        <span className="min-w-0 flex-1 truncate" lang={value.lang} title={value.text}>{value.text}</span>
        {minutes(picture.now) - minutes(at) <= 15 && <Badge size="sm" variant="outline">Updated</Badge>}
        <Badge size="sm" variant="ghost">{value.lang.toUpperCase()}</Badge>
      </li>;
    })}
  </ul>;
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
  const kindRow: Record<Milestone['value']['kind'], string> = {
    Briefing: 'top-0', EECOMM: 'top-2', Press: 'top-4', NCCN: 'top-6', Handover: 'top-0',
  };
  return <div className="grid gap-1.5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
      <span className="text-text-secondary"><Time picture={picture} at={start} />–<Time picture={picture} at={end} /> · Europe/Brussels</span>
      <span className="font-semibold"><NextMilestone picture={picture} /></span>
    </div>
    <div className="mx-1">
      <div className="relative h-8 border-b border-line-strong">
        <span className="absolute bottom-0 h-0.5 bg-text-secondary" style={{ width: position(picture.now) }} />
        <ol aria-label="Past and next milestones">
          {ticks.map(({ entry: { at, value: { kind, label } }, next }) => (
            <li key={`${at}:${label}`} className={cn('absolute h-2 w-0 border-l border-text-secondary', kindRow[kind], next && 'border-dashed border-foreground')}
              style={{ left: position(at) }} title={`${at} · ${label}`}>
              <span className="sr-only"><Time picture={picture} at={at} /> {label}{next && ' (next)'}</span>
            </li>
          ))}
        </ol>
        <span className="absolute inset-y-0 border-l-2 border-foreground" style={{ left: position(picture.now) }} />
      </div>
    </div>
    <div className="flex flex-wrap justify-between gap-x-3 text-xs text-text-secondary">
      <span>{latest ? <>Latest · {latest.value.label} <Time picture={picture} at={latest.at} /></> : 'No past milestones'}</span>
      <span className="font-semibold text-foreground">Now <Time picture={picture} at={picture.now} /></span>
    </div>
  </div>;
}

const tileGroups = [
  [
    { id: 'incidents', title: 'Incidents', Icon: Siren, Body: IncidentBoard, weight: 'grow' },
  ],
  [
    { id: 'weather', title: 'Weather & alerts', Icon: CloudSnow, Body: Weather, weight: 'natural' },
    { id: 'map', title: 'Grid map', Icon: Network, Body: GridMap, weight: 'grow' },
  ],
  [
    { id: 'attention', title: 'Needs attention', Icon: ListChecks, Body: AttentionList, weight: 'grow' },
    { id: 'outdated', title: 'Outdated outside', Icon: GitFork, Body: OutdatedList, weight: 'natural' },
    { id: 'messages', title: 'Latest messages', Icon: Megaphone, Body: Messages, weight: 'feed' },
  ],
] as const;
const footer = [{ id: 'timeline', title: 'Crisis timeline', Icon: CalendarClock, Body: Timeline, weight: 'natural' }] as const;
type Tile = (typeof tileGroups)[number][number] | (typeof footer)[number];

function WallTile({ tile: { id, title, Body, Icon, weight }, picture, wide = false }: PictureProps & { tile: Tile; wide?: boolean }) {
  const titleId = useId();
  return <section aria-labelledby={titleId} className={cn('wall-tile', wide && 'wall-wide')} data-tile={id} data-weight={weight}>
    <Card size="sm" className="h-full min-h-0 gap-2">
      <CardHeader>
        <h2 id={titleId} className="flex items-center gap-2 font-heading text-md font-semibold">
          <Icon className="size-4 text-text-secondary" aria-hidden="true" />{title}
        </h2>
      </CardHeader>
      <CardContent className="wall-tile-body min-h-0 flex-1">
        <Body picture={picture} />
      </CardContent>
    </Card>
  </section>;
}

export function WallPictureView({ picture, state }: PictureProps & { state: ClockState }) {
  return <div className="wall-picture tabular-nums">
    <header className="wall-header flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b pb-3">
      <div className="min-w-0">
        <DialogTitle className="truncate text-title full:text-display">{picture.scenario.name}</DialogTitle>
        <p className="truncate text-sm text-text-secondary">{picture.scenario.id} · <time dateTime={picture.scenario.date}>{picture.scenario.dateLabel}</time></p>
      </div>
      <div className="order-last flex w-full flex-wrap items-center gap-x-5 gap-y-1 narrow:order-none narrow:w-auto">
        <div className="flex items-center gap-2">
          <span className="font-heading text-display font-semibold full:text-counter"><Time picture={picture} at={picture.now} /></span>
          <span className="text-xs text-text-secondary"><span className="block font-semibold text-foreground">{state}</span>{duration(picture.scenario.start, picture.now)} elapsed</span>
        </div>
        <p className="flex items-start gap-1.5 text-sm text-text-secondary">
          <CalendarClock className="mt-0.5 size-4 shrink-0" /><span><strong className="text-foreground">Next</strong> · <NextMilestone picture={picture} /></span>
        </p>
      </div>
      <DialogClose asChild><Button variant="outline"><Minimize2 data-icon="inline-start" />Exit <Kbd>Esc</Kbd></Button></DialogClose>
    </header>
    <Figures picture={picture} />
    <div className="wall-tiles">
      {tileGroups.map((group) => (
        <div className="wall-column" key={group[0].id}>
          {group.map((tile) => <WallTile key={tile.id} tile={tile} picture={picture} />)}
        </div>
      ))}
      {footer.map((tile) => <WallTile key={tile.id} tile={tile} picture={picture} wide />)}
    </div>
  </div>;
}
