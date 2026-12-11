import { useState } from 'react';
import { ArrowLeft, Plus, Search } from 'lucide-react';
import { Wordmark } from '@/app/icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import './component-directions.css';

const gallery = '#/design-system/component-directions';
const systems = [
  { id: 'graphite', name: 'Graphite', description: 'Compact dark', tabs: 'line' },
  { id: 'paper', name: 'Paper', description: 'Warm light', tabs: 'default' },
  { id: 'signal', name: 'Signal', description: 'Spacious dark', tabs: 'default' },
] as const;
type System = typeof systems[number];

const states = { Ready: 'normal', Pending: 'degraded', Blocked: 'out' } as const;
type State = keyof typeof states;
type Item = { id: number; name: string; state: State };
const sample: Item[] = [
  { id: 1, name: 'Atlas', state: 'Ready' },
  { id: 2, name: 'Relay', state: 'Pending' },
  { id: 3, name: 'Studio', state: 'Blocked' },
];

const periods = {
  Week: { labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], values: [9, 14, 11, 24, 17, 21, 28] },
  Month: { labels: ['1–7', '8–14', '15–21', '22–28'], values: [41, 96, 68, 109] },
};

export function ComponentDirections({ system }: { system: string | null }) {
  const focused = systems.find(({ id }) => id === system);

  return (
    <div className="min-h-full bg-background text-foreground">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-3 narrow:px-6">
          <Wordmark />
          <Button asChild size="sm" variant="ghost"><a href="#/design-system"><ArrowLeft /> Design system</a></Button>
        </div>
      </header>
      <main className={cn('mx-auto px-4 pb-10 pt-7 narrow:px-6 narrow:pt-9', focused ? 'max-w-xl' : 'max-w-7xl')}>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-sans text-display font-semibold tracking-tighter">Design system studies</h1>
          <div className="flex flex-wrap gap-1">
            {focused?.id === 'graphite' && (
              <Button asChild size="sm" variant="outline"><a href="#/">Open dashboard</a></Button>
            )}
            <Button asChild size="sm" variant="ghost">
              <a href={focused ? gallery : `${gallery}?system=graphite`}>{focused ? 'Compare systems' : 'Open Graphite'}</a>
            </Button>
          </div>
        </div>
        {!focused && (
          <nav aria-label="Jump to a design system" className="mb-4 flex flex-wrap gap-1.5 compact:hidden">
            {systems.map(({ id, name }) => (
              <Button key={id} size="sm" variant="outline" onClick={() => document.getElementById(id)?.focus()}>{name}</Button>
            ))}
          </nav>
        )}
        {focused ? <SystemSpecimen key={focused.id} system={focused} /> : (
          <div className="mx-auto grid max-w-lg gap-4 compact:max-w-none compact:grid-cols-3">
            {systems.map((system) => <SystemSpecimen key={system.id} system={system} />)}
          </div>
        )}
      </main>
    </div>
  );
}

function SystemSpecimen({ system }: { system: System }) {
  const { id, name, description, tabs } = system;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [items, setItems] = useState(sample);
  const [selected, setSelected] = useState([sample[0].id]);
  const [period, setPeriod] = useState('Week');
  const rows = items.filter((item) => (filter === 'All' || item.state === filter) && item.name.toLowerCase().includes(query.trim().toLowerCase()));

  function reset() {
    setItems(sample);
    setQuery('');
    setFilter('All');
    setSelected([sample[0].id]);
    setPeriod('Week');
  }

  function addItem() {
    setItems((current) => {
      const next = current.length + 1;
      return [{ id: next, name: next === 4 ? 'Untitled' : `Untitled ${next - 3}`, state: 'Ready' }, ...current];
    });
    setQuery('');
    setFilter('All');
  }

  return (
    <section data-ui id={id} tabIndex={-1} aria-labelledby={`${id}-heading`} data-preview-system={id} className="system-specimen min-w-0 border bg-background text-foreground">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 id={`${id}-heading`} className="text-title font-semibold tracking-tight">{name}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{description}</p>
        </div>
        <div className="flex shrink-0 gap-1 pt-1" role="img" aria-label="Surface, text, and accent swatches">
          <span className="size-4 rounded-xs border border-input bg-card" />
          <span className="size-4 rounded-xs bg-foreground" />
          <span className="size-4 rounded-xs bg-primary" />
        </div>
      </header>

      <div className="system-controls">
        <div className="flex items-center gap-2">
          <Button className="system-button" onClick={addItem}><Plus /> Add item</Button>
          <Button className="system-button" variant="outline" onClick={reset}>Reset</Button>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <InputGroup className="system-input">
            <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
            <InputGroupInput value={query} onChange={(event) => setQuery(event.target.value)} aria-label={`Search ${name} items`} placeholder="Search…" />
          </InputGroup>
          <Select value={filter} onValueChange={setFilter}>
            <SelectTrigger aria-label={`Filter ${name} by status`} className="system-select"><SelectValue /></SelectTrigger>
            <SelectContent data-preview-system={id} position="popper" align="end">
              {['All', ...Object.keys(states)].map((state) => <SelectItem key={state} value={state}>{state}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="system-list border border-border" aria-live="polite">
        {rows.length ? (
          <ul aria-label={`${name} items`} className="divide-y divide-border">
            {rows.map(({ id: itemId, name: itemName, state }) => (
              <li key={itemId} className="system-row" data-selected={selected.includes(itemId)}>
                <Checkbox aria-label={`Select ${itemName} in ${name}`} checked={selected.includes(itemId)} onCheckedChange={(checked) => {
                  setSelected((current) => checked ? [...current, itemId] : current.filter((value) => value !== itemId));
                }} />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{itemName}</span>
                <Badge shape="square" variant={states[state]}>{state}</Badge>
              </li>
            ))}
          </ul>
        ) : <p className="px-3 py-5 text-sm text-muted-foreground">No matching items</p>}
      </div>

      <Tabs value={period} onValueChange={setPeriod}>
        <Card className="system-card">
          <CardHeader>
            <CardTitle>Activity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <TabsList aria-label={`${name} activity range`} className="system-period" variant={tabs}>
              {Object.keys(periods).map((range) => <TabsTrigger key={range} value={range}>{range}</TabsTrigger>)}
            </TabsList>
            {Object.entries(periods).map(([range, data]) => (
              <TabsContent key={range} value={range}>
                <ActivityBars labels={data.labels} values={data.values} />
              </TabsContent>
            ))}
          </CardContent>
        </Card>
      </Tabs>
    </section>
  );
}

function ActivityBars({ labels, values }: { labels: string[]; values: number[] }) {
  const max = Math.max(...values);
  return (
    <figure className="system-chart" aria-label={`Sample activity. ${labels.map((label, index) => `${label}: ${values[index]}`).join(', ')}`} role="img">
      <div aria-hidden="true" className="flex h-16 items-end gap-1.5 border-b border-border">
        {values.map((value, index) => (
          <span key={labels[index]} className="system-bar flex h-full flex-1 items-end" data-last={index === values.length - 1}>
            <span className="block w-full" style={{ height: `${value / max * 100}%` }} />
          </span>
        ))}
      </div>
      <div aria-hidden="true" className="mt-1.5 flex gap-1.5 text-center text-xs text-muted-foreground">
        {labels.map((label) => <span key={label} className="min-w-0 flex-1">{label}</span>)}
      </div>
    </figure>
  );
}
