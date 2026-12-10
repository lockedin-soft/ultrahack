import { useEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, CircleAlert, LoaderCircle, Network, Search } from 'lucide-react';
import type { WorkspaceAccount } from '@/auth/AuthGate';
import { Wordmark } from '@/app/icons';
import { workspaceCopy as copy, workspaceScreenHref } from '@/app/workspace-copy';
import { winterStorm } from '@/app/winter-storm/replay';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Pressable } from '@/components/ui/pressable';
import { Slider } from '@/components/ui/slider';
import { Textarea } from '@/components/ui/textarea';
import { clock, minutes } from '@/map/grid-adapter';
import { AppBar, AppBarLogo, ScreenMenu, ScreenTabs, UserMenu } from '@/navigation';
import { analyze, type AnalysisReference, type AnalysisResult } from './analysis-api';
import { ResultView } from './ResultView';
import { AnalysisAnswer, ReferenceDialog, toolLabels, type OpenReference } from './References';

const examples = [
  {
    label: 'Chart reported operating statuses',
    playhead: '17:45',
    question: 'Chart the counts of reported operating statuses.',
  },
  {
    label: 'Map circuits out of service',
    playhead: '17:45',
    question: 'At 17:45, use the operating-status facts to make a map of circuits out of service. '
      + 'Use the out-of-service query_facts rows directly as the map rows so the lines are colored by their reported status. '
      + 'Leave out the station rows and topology rows. Cite the source for each circuit.',
  },
  {
    label: 'Compare Arlon–Bastogne circuits',
    playhead: '20:30',
    question: 'Compare circuits 220.142 and 220.143 at 16:00 versus 20:30. Read operating_status facts at each time without a value filter. '
      + 'Use a comparison view and cite each status.',
  },
  {
    label: 'Trace the Arlon–Bastogne outage',
    playhead: '20:30',
    question: 'Find the Arlon–Bastogne outage in the incident replay, then look up that incident’s full history. '
      + 'Build a timeline of the outage and partial restoration. Cite each phase marker and identify the circuit that stayed out.',
  },
];

type Turn = { id: number; question: string; playhead: string; result: AnalysisResult };

export function AnalysisWorkspace({ account }: { account: WorkspaceAccount | null }) {
  const [time, setTime] = useState(minutes(winterStorm.initial));
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [selected, setSelected] = useState<number>();
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState<string>();
  const [opened, setOpened] = useState<AnalysisReference>();
  const [referenceOpen, setReferenceOpen] = useState(false);
  const referenceTrigger = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);
  const nextId = useRef(0);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const playhead = clock(time);
  const turn = turns.find(({ id }) => id === selected);
  const nav = { screens: copy.screens, current: 'analysis', label: copy.screensLabel,
    onSelect: (id: string) => { window.location.hash = workspaceScreenHref(id); } };
  const openReference: OpenReference = (id, trigger) => {
    const reference = turn?.result.references.find((entry) => entry.id === id);
    if (!turn || !reference) return;
    referenceTrigger.current = trigger;
    setOpened(reference);
    setReferenceOpen(true);
  };

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    resultHeading.current?.focus({ preventScroll: true });
    resultHeading.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  async function run(question: string, examplePlayhead?: string) {
    const prompt = question.trim();
    if (!prompt || request.current) return;
    const requestedPlayhead = examplePlayhead ?? playhead;
    const controller = new AbortController();
    request.current = controller;
    if (examplePlayhead) setTime(minutes(examplePlayhead));
    setError(undefined);
    setPending(prompt);
    try {
      const previous = examplePlayhead ? [] : turns.filter((item) => item.playhead === requestedPlayhead).slice(-4).map((item) => item.question);
      const result = await analyze(prompt, requestedPlayhead, previous, account?.accessToken, controller.signal);
      if (controller.signal.aborted) return;
      const id = nextId.current++;
      setTurns((current) => [...current, { id, question: prompt, playhead: requestedPlayhead, result }]);
      setSelected(id);
      setInput('');
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : 'The investigation could not run. Try again.');
        setInput(prompt);
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setPending(undefined);
      }
    }
  }

  return (
    <div className="min-h-dvh bg-card text-foreground">
      <AppBar
        logo={<AppBarLogo href={copy.homeHref}><Wordmark /></AppBarLogo>}
        tabs={<ScreenTabs {...nav} />}
        menu={<ScreenMenu {...nav} />}
        actions={account && (
          <UserMenu name={account.name} triggerLabel={copy.user.triggerLabel} menuLabel={copy.user.menuLabel}
            items={[{ id: 'sign-out', label: account.signingOut ? 'Signing out…' : 'Sign out',
              onSelect: account.signOut, disabled: account.signingOut, keepOpen: true }]} error={account.signOutError} />
        )}
      />
      <main className="mx-auto grid max-w-screen-full gap-6 px-4 py-6 narrow:px-6">
        <div className="grid gap-4 compact:grid-cols-3">
          <div className="grid content-center gap-1">
            <h1 className="font-heading text-2xl font-semibold">Analysis workspace</h1>
            <p className="text-ui text-muted-foreground">Investigate the Winter storm Aurel exercise replay.</p>
          </div>
          <Card variant="strip" size="sm" className="compact:col-span-2">
            <CardContent className="grid gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">Replay time · Brussels</span>
                <time className="font-mono text-lg tabular-nums">{playhead}</time>
              </div>
              <Slider value={[time]} min={minutes(winterStorm.start)} max={minutes(winterStorm.end)} step={1}
                disabled={Boolean(pending)} onValueChange={([value]) => setTime(value)}
                thumbProps={{ 'aria-label': 'Replay playhead', 'aria-valuetext': `${playhead} Brussels time` }} />
              <div className="flex justify-between text-2xs tabular-nums text-muted-foreground">
                <span>{winterStorm.start}</span><span>{winterStorm.end}</span>
              </div>
            </CardContent>
          </Card>
        </div>
        <div className="grid items-start gap-4 compact:grid-cols-3">
          <aside aria-label="Investigation controls" className="grid min-w-0 gap-4 compact:sticky compact:top-4">
            <Card>
              <CardHeader><CardTitle><h2>Ask about the replay</h2></CardTitle></CardHeader>
              <CardContent>
                <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); void run(input); }}>
                  <Textarea aria-label="Investigation question" placeholder="What changed at Bastogne?" value={input}
                    maxLength={1200} onChange={(event) => setInput(event.target.value)} />
                  <Button type="submit" className="justify-self-start" disabled={!input.trim() || Boolean(pending)}>
                    {pending ? <LoaderCircle className="motion-safe:animate-spin" /> : <Search />}Investigate
                  </Button>
                </form>
              </CardContent>
            </Card>
            <Card size="sm">
              <CardHeader><CardTitle><h2>Examples</h2></CardTitle></CardHeader>
              <CardContent className="grid gap-1">
                {examples.map((example) => (
                  <Pressable key={example.label} disabled={Boolean(pending)} onClick={() => void run(example.question, example.playhead)}
                    className="flex items-start gap-2 rounded-md p-2 text-left text-ui text-text-secondary hover:bg-accent hover:text-foreground disabled:opacity-50">
                    <ArrowUpRight aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <span className="min-w-0 flex-1">{example.label}</span>
                    <time dateTime={example.playhead} className="shrink-0 text-xs tabular-nums text-muted-foreground">{example.playhead}</time>
                  </Pressable>
                ))}
              </CardContent>
            </Card>
            {turns.length > 0 && (
              <Card size="sm">
                <CardHeader><CardTitle><h2>Investigations</h2></CardTitle></CardHeader>
                <CardContent className="grid gap-1">
                  {[...turns].reverse().map((item) => (
                    <Pressable key={item.id} aria-pressed={selected === item.id} onClick={() => setSelected(item.id)}
                      className="grid gap-1 rounded-md p-2 text-left text-ui text-text-secondary hover:bg-accent aria-pressed:bg-accent aria-pressed:text-foreground">
                      <span className="break-words">{item.question}</span>
                      <span className="text-2xs tabular-nums text-muted-foreground">{item.playhead}</span>
                    </Pressable>
                  ))}
                </CardContent>
              </Card>
            )}
          </aside>

          <section aria-label="Investigation results" className="grid min-w-0 gap-4 compact:col-span-2">
            {error && <Alert variant="destructive"><CircleAlert /><AlertTitle>Investigation unavailable</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
            {pending && (
              <Card>
                <CardContent role="status" className="flex items-start gap-3">
                  <LoaderCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0 motion-safe:animate-spin" />
                  <div className="grid gap-1">
                    <p className="font-medium">Reading the replay at {playhead}</p>
                    <p className="break-words text-ui text-muted-foreground">{pending}</p>
                  </div>
                </CardContent>
              </Card>
            )}
            {!turn && !pending && !error && (
              <Card className="min-h-64 justify-center">
                <CardContent className="grid justify-items-center gap-3 py-8 text-center">
                  <span className="grid size-12 place-items-center rounded-lg border bg-strip text-muted-foreground"><Network aria-hidden="true" /></span>
                  <div className="grid gap-1">
                    <h2 className="font-heading text-lg font-medium">Start an investigation</h2>
                    <p className="text-ui text-muted-foreground">Maps, charts and cited reports appear here.</p>
                  </div>
                </CardContent>
              </Card>
            )}
            {turn && (
              <>
                <Card>
                  <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>Replay at {turn.playhead} Brussels</span>
                      {turn.playhead !== playhead && (
                        <Button size="xs" variant="outline" disabled={Boolean(pending)} onClick={() => void run(turn.question)}>
                          <ArrowDownRight />Run at {playhead}
                        </Button>
                      )}
                    </div>
                    <CardTitle className="break-words"><h2 ref={resultHeading} tabIndex={-1}>{turn.question}</h2></CardTitle>
                  </CardHeader>
                  <CardContent><AnalysisAnswer result={turn.result} onReference={openReference} /></CardContent>
                </Card>
                {turn.result.views.map((view, index) => (
                  <ResultView key={`${turn.id}-${index}`} view={view} onReference={openReference} />
                ))}
                {turn.result.trace.length > 0 && (
                  <Collapsible className="rounded-md border bg-background">
                    <CollapsibleTrigger asChild>
                      <Button variant="ghost" className="w-full justify-start">Data reads · {turn.result.trace.length}</Button>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <ol className="grid gap-2 border-t p-3 text-xs text-muted-foreground">
                        {turn.result.trace.map((item, index) => (
                          <li key={index} className="flex flex-wrap justify-between gap-2">
                            <span>{toolLabels[item.tool] ?? item.tool}</span>
                            <span className="tabular-nums">{item.at} · {item.rows} rows{item.truncated ? ' shown' : ''}</span>
                          </li>
                        ))}
                      </ol>
                    </CollapsibleContent>
                  </Collapsible>
                )}
              </>
            )}
          </section>
        </div>
      </main>
      <ReferenceDialog reference={opened} open={referenceOpen} onClose={() => setReferenceOpen(false)}
        restoreFocus={() => referenceTrigger.current?.focus({ preventScroll: true })} />
    </div>
  );
}
