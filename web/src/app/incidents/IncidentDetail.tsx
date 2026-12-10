import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeftIcon, ArrowRightIcon, Clock3Icon, GitBranchIcon, ListChecksIcon, MapIcon,
  MapPinIcon, TimerIcon, TriangleAlertIcon, UsersIcon, type LucideIcon,
} from 'lucide-react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { IncidentLevelBadge, IncidentTime } from './IncidentCard';
import { IncidentMap } from './IncidentMap';
import type { IncidentSummary } from './types';
import type { IncidentDetailData, IncidentFact, SiteElement } from './data/mock-detail';

export function IncidentBackLink({ href }: { href: string }) {
  return (
    <Button asChild size="sm" variant="ghost" className="self-start">
      <a href={href}><ArrowLeftIcon /> Incidents</a>
    </Button>
  );
}

function IncidentClock({ incident, recordedAt }: { incident: IncidentSummary; recordedAt?: string }) {
  const end = incident.resolvedAt ?? recordedAt;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (end) return;
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [end]);

  const seconds = Math.max(0, Math.floor(((end ? Date.parse(end) : now) - Date.parse(incident.startedAt)) / 1000));
  const digits = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainder = seconds % 60;

  return (
    <dl className="flex flex-col gap-2 border-t pt-4 narrow:border-t-0 narrow:border-l narrow:pt-0 narrow:pl-6">
      <div>
        <dt className="flex items-center gap-1.5 text-xs text-text-tertiary">
          <TimerIcon aria-hidden="true" className="size-4" />
          {incident.resolvedAt ? 'Time to resolution' : 'Elapsed time'}
        </dt>
        <dd className="t mt-1 text-display text-primary" aria-label={`${hours} hours, ${minutes} minutes, ${remainder} seconds`}>
          {digits(hours)}:{digits(minutes)}:{digits(remainder)}
        </dd>
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Started</dt>
        <dd><IncidentTime iso={incident.startedAt} format="date-time" /> Brussels</dd>
      </div>
      {!incident.resolvedAt && recordedAt && (
        <div className="flex items-baseline gap-2 text-xs">
          <dt className="text-muted-foreground">Exercise snapshot</dt>
          <dd><IncidentTime iso={recordedAt} /></dd>
        </div>
      )}
    </dl>
  );
}

function IncidentPanel({ title, icon: Icon, trailing, children }: {
  title: string; icon: LucideIcon; trailing?: ReactNode; children: ReactNode;
}) {
  return (
    <Card className="gap-0 pt-0">
      <CardHeader className="items-center border-b bg-strip py-3 [&.border-b]:pb-3">
        <h2 className="flex items-center gap-2 text-md">
          <Icon aria-hidden="true" className="size-4 text-text-tertiary" /> {title}
        </h2>
        {trailing && <CardAction className="self-center">{trailing}</CardAction>}
      </CardHeader>
      <CardContent className="pt-4">{children}</CardContent>
    </Card>
  );
}

function PanelMessage({ children }: { children: ReactNode }) {
  return <p className="text-sm text-text-tertiary">{children}</p>;
}

function IncidentTimeline({ facts }: { facts: IncidentFact[] }) {
  const chronological = [...facts].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return (
    <IncidentPanel title="Timeline and log" icon={Clock3Icon}>
      <Tabs defaultValue="timeline" className="gap-4">
        <TabsList aria-label="Incident history view">
          <TabsTrigger value="timeline" className="px-3">Timeline</TabsTrigger>
          <TabsTrigger value="log" className="px-3">Fact log</TabsTrigger>
        </TabsList>
        <TabsContent value="timeline">
          <ol className="ml-1 border-l border-line-strong">
            {chronological.map(({ at, title, source }) => (
              <li key={`${at}-${title}`} className="relative grid gap-1 py-3 pl-5 narrow:grid-cols-[--spacing(24)_1fr] narrow:gap-3">
                <span aria-hidden="true" className="absolute top-4 -left-1 size-2 rounded-full bg-primary" />
                <IncidentTime iso={at} className="t pt-0.5 text-xs" />
                <div>
                  <p className="text-sm font-medium">{title}</p>
                  {source && <p className="mt-1 text-xs text-muted-foreground">{source}</p>}
                </div>
              </li>
            ))}
          </ol>
        </TabsContent>
        <TabsContent value="log">
          <ul className="divide-y">
            {[...chronological].reverse().map(({ at, title, source }) => (
              <li key={`${at}-${title}`} className="grid gap-1 py-3 narrow:grid-cols-[--spacing(40)_minmax(0,1fr)_--spacing(44)] narrow:gap-4">
                <IncidentTime iso={at} format="date-time" />
                <p className="text-sm text-text-secondary">{title}</p>
                <p className="text-xs text-muted-foreground">{source}</p>
              </li>
            ))}
          </ul>
        </TabsContent>
      </Tabs>
    </IncidentPanel>
  );
}

function TerminalSite({ site, location }: { site: SiteElement[]; location: string }) {
  return (
    <IncidentPanel title="Terminal site" icon={GitBranchIcon}>
      {site.length ? (
        <figure className="flex flex-col gap-4">
          <figcaption className="flex flex-wrap items-center justify-between gap-2 text-sm text-text-secondary">
            {location} <Badge variant="outline" shape="square">Simplified schematic</Badge>
          </figcaption>
          <ol className="flex flex-col gap-3 rounded-lg border bg-background p-4 narrow:flex-row narrow:items-center">
            {site.map(({ name, state }, index) => (
              <li key={name} className="flex min-w-0 flex-1 flex-col items-center gap-3 narrow:flex-row">
                {index > 0 && <ArrowRightIcon aria-hidden="true" className="size-4 shrink-0 rotate-90 text-text-tertiary narrow:rotate-0" />}
                <Card size="sm" className="w-full border-op-out/50">
                  <CardContent>
                    <p className="text-sm font-medium">{name}</p>
                    <p className="mt-1 text-xs text-op-out-foreground">{state}</p>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ol>
        </figure>
      ) : <PanelMessage>No affected-area schematic is available for this incident.</PanelMessage>}
    </IncidentPanel>
  );
}

function IncidentOverview({ incident, detail }: { incident: IncidentSummary; detail: IncidentDetailData }) {
  return (
    <div className="grid items-start gap-4 compact:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <IncidentPanel title="Incident area" icon={MapIcon}>
          <IncidentMap assetIds={incident.assetIds} location={incident.location} />
        </IncidentPanel>
        <IncidentPanel title="Open conflicts" icon={TriangleAlertIcon}
          trailing={<Badge variant="conflict-count">{incident.metrics.conflicts}</Badge>}>
          {detail.conflicts.length ? (
            <ul className="space-y-3">
              {detail.conflicts.map(({ title, report, update }) => (
                <li key={title} className="rounded-lg border border-iq-conflict/55 bg-iq-conflict/5 p-3">
                  <h3 className="text-sm font-medium text-iq-conflict">{title}</h3>
                  <p className="mt-2 text-ui text-text-secondary">{report}</p>
                  <p className="mt-1 text-ui text-text-secondary">{update}</p>
                </li>
              ))}
            </ul>
          ) : <PanelMessage>{incident.metrics.conflicts ? 'Conflict details are unavailable in this exercise record.' : 'No open conflicts.'}</PanelMessage>}
        </IncidentPanel>
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <IncidentPanel title="Open actions" icon={ListChecksIcon}
          trailing={detail.actions.length > 0 && <Badge variant="count">{detail.actions.length}</Badge>}>
          {detail.actions.length ? (
            <ul className="space-y-2">
              {detail.actions.map(({ title, owner, status }) => (
                <li key={title} className="tile rounded-md p-3">
                  <p className="text-sm font-medium">{title}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Badge variant="outline" shape="square">{owner}</Badge>
                    <span className="text-xs text-text-tertiary">{status}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : <PanelMessage>No open actions recorded.</PanelMessage>}
        </IncidentPanel>
        <IncidentPanel title="People involved" icon={UsersIcon}
          trailing={incident.metrics.people > 0 && <Badge variant="count">{incident.metrics.people}</Badge>}>
          {detail.teams.length ? (
            <Accordion type="multiple">
              {detail.teams.map(({ name, people }) => (
                <AccordionItem key={name} value={name}>
                  <AccordionTrigger className="items-center gap-2">
                    {name} {people.length > 0 && <Badge variant="count">{people.length}</Badge>}
                  </AccordionTrigger>
                  <AccordionContent>
                    {people.length ? (
                      <ul className="divide-y">
                        {people.map((person) => (
                          <li key={person.name} className="py-2">
                            <span className="block text-ui font-medium">{person.name}</span>
                            <span className="text-xs text-text-tertiary">{person.role}</span>
                          </li>
                        ))}
                      </ul>
                    ) : <PanelMessage>No participant names recorded.</PanelMessage>}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          ) : <PanelMessage>No teams recorded.</PanelMessage>}
        </IncidentPanel>
      </div>
    </div>
  );
}

export function IncidentDetail({ incident, detail, backHref }: {
  incident: IncidentSummary; detail: IncidentDetailData; backHref: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [incident.id]);

  return (
    <section className="mx-auto flex w-full max-w-7xl flex-col gap-4" aria-labelledby="incident-title">
      <IncidentBackLink href={backHref} />
      <Card className="gap-0 bg-strip">
        <CardContent className="grid items-start gap-4 narrow:grid-cols-[minmax(0,1fr)_auto] narrow:gap-6">
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <IncidentLevelBadge level={incident.level} />
              <Badge variant={incident.status === 'resolved' ? 'normal' : 'outline'}>
                {incident.status === 'resolved' ? 'Resolved' : 'Ongoing'}
              </Badge>
              {incident.isMock && <Badge variant="plain">{incident.scenarioId} · Exercise</Badge>}
            </div>
            <h1 id="incident-title" ref={heading} tabIndex={-1} className="text-display tracking-tighter outline-none">
              {incident.title}
            </h1>
            <p className="flex items-center gap-2 text-sm text-text-tertiary">
              <MapPinIcon aria-hidden="true" className="size-4 shrink-0" /> {incident.location}
            </p>
            <p className="mt-1 text-sm text-text-secondary">{incident.summary}</p>
            {detail.description && <p className="text-sm text-text-tertiary">{detail.description}</p>}
          </div>
          <IncidentClock incident={incident} recordedAt={detail.recordedAt} />
        </CardContent>
      </Card>
      <Tabs defaultValue="overview" className="gap-4">
        <TabsList aria-label="Incident detail" variant="line" className="max-w-full">
          <TabsTrigger value="overview" className="px-2 narrow:px-4">Overview</TabsTrigger>
          <TabsTrigger value="timeline" className="px-2 narrow:px-4">Timeline and log</TabsTrigger>
          <TabsTrigger value="site" className="px-2 narrow:px-4">Terminal site</TabsTrigger>
        </TabsList>
        <TabsContent value="overview"><IncidentOverview incident={incident} detail={detail} /></TabsContent>
        <TabsContent value="timeline"><IncidentTimeline facts={detail.facts} /></TabsContent>
        <TabsContent value="site"><TerminalSite site={detail.site} location={incident.location} /></TabsContent>
      </Tabs>
    </section>
  );
}
