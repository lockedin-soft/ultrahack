import { useEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ChevronDown, CircleAlert, LoaderCircle, Search } from 'lucide-react';
import type { WorkspaceAccount } from '@/auth/AuthGate';
import { Wordmark } from '@/app/icons';
import { navigateWorkspaceScreen, workspaceCopy as copy, workspaceReplayTime, workspaceScreenHref } from '@/app/workspace-copy';
import { winterStorm } from '@/app/winter-storm/replay';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Pressable } from '@/components/ui/pressable';
import { cn } from '@/lib/utils';
import { Slider } from '@/components/ui/slider';
import { Textarea } from '@/components/ui/textarea';
import { clock, minutes } from '@/map/grid-adapter';
import { AppBar, AppBarLogo, ScreenMenu, ScreenTabs, UserMenu } from '@/navigation';
import { analyze, type AnalysisReference, type AnalysisResult } from './analysis-api';
import { ResultView } from './ResultView';
import { AnalysisAnswer, ReferenceDialog, toolLabels, type OpenReference } from './References';

const examples = [
  {
    playhead: '17:45',
    question: 'Chart how many grid assets were reported in service, out of service, or restricted.',
  },
  {
    playhead: '17:45',
    question: 'Show me a map of the power lines reported out of service.',
  },
  {
    playhead: '20:30',
    question: 'How did the two Arlon–Bastogne power lines change between 16:00 and 20:30? Show them side by side.',
  },
  {
    playhead: '20:30',
    question: 'When did the Arlon–Bastogne outage start, and what was restored? Show me a timeline.',
  },
];

const startMinute = minutes(winterStorm.start);
const endMinute = minutes(winterStorm.end);

function initialTime() {
  const fromRoute = workspaceReplayTime(window.location.hash, startMinute * 60, endMinute * 60);
  return fromRoute === undefined ? minutes(winterStorm.initial) : Math.floor(fromRoute / 60);
}

type Turn = { id: number; question: string; playhead: string; result: AnalysisResult };

export function AnalysisWorkspace({ account }: { account: WorkspaceAccount | null }) {
  const [time, setTime] = useState(initialTime);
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
  const hasResultArea = Boolean(turn || pending || error);
  const nav = { screens: copy.screens, current: 'analysis', label: copy.screensLabel,
    onSelect: (id: string) => navigateWorkspaceScreen(id, time * 60) };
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
    if (!prompt || request.current) return false;
    const requestedPlayhead = examplePlayhead ?? playhead;
    const controller = new AbortController();
    request.current = controller;
    if (examplePlayhead) setTime(minutes(examplePlayhead));
    setError(undefined);
    setPending(prompt);
    try {
      const previous = examplePlayhead ? [] : turns.filter((item) => item.playhead === requestedPlayhead).slice(-4).map((item) => item.question);
      const result = await analyze(prompt, requestedPlayhead, previous, account?.accessToken, controller.signal);
      if (controller.signal.aborted) return false;
      const id = nextId.current++;
      setTurns((current) => [...current, { id, question: prompt, playhead: requestedPlayhead, result }]);
      setSelected(id);
      return true;
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : 'The investigation could not run. Try again.');
      }
      return false;
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setPending(undefined);
      }
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <AppBar
        className="shrink-0 bg-card"
        logo={<AppBarLogo href={workspaceScreenHref('dashboard', time * 60)} edition={copy.edition}><Wordmark /></AppBarLogo>}
        tabs={<ScreenTabs {...nav} />}
        menu={<ScreenMenu {...nav} />}
        actions={account && (
          <UserMenu name={account.name} triggerLabel={copy.user.triggerLabel} menuLabel={copy.user.menuLabel}
            items={[{ id: 'sign-out', label: account.signingOut ? 'Signing out…' : 'Sign out',
              onSelect: account.signOut, disabled: account.signingOut, keepOpen: true }]} error={account.signOutError} />
        )}
      />
      <main className="flex-1">
        <div className="mx-auto max-w-7xl px-4 pb-8 pt-5 narrow:px-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-display font-semibold tracking-tighter">Analysis</h1>
            <Collapsible className="group/asof relative w-full narrow:w-auto">
              <CollapsibleTrigger asChild>
                <Button variant="outline" size="sm" className="gap-2 text-ui">
                  <span className="text-text-secondary">As of</span><time className="t font-medium">{playhead}</time>
                  <ChevronDown className="transition-transform group-data-[state=open]/asof:rotate-180" />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-2 grid min-w-64 gap-2 rounded-md border bg-card p-3 narrow:absolute narrow:right-0 narrow:z-(--z-raised)">
                <span className="text-ui text-text-secondary">Brussels time</span>
                <Slider track="thin" value={[time]} min={startMinute} max={endMinute} step={1}
                  disabled={Boolean(pending)} onValueChange={([value]) => setTime(value)}
                  thumbProps={{ 'aria-label': 'Replay playhead', 'aria-valuetext': `${playhead} Brussels time` }} />
                <div className="t flex justify-between text-ui text-text-secondary">
                  <span>{winterStorm.start}</span><span>{winterStorm.end}</span>
                </div>
              </CollapsibleContent>
            </Collapsible>
          </div>

          <div className={cn('grid items-start gap-4', hasResultArea ? 'compact:grid-cols-[minmax(0,--spacing(80))_minmax(0,1fr)]' : 'mx-auto max-w-3xl pt-4')}>
            <aside aria-label="Investigation controls" className={cn('grid min-w-0 gap-4', hasResultArea && 'compact:sticky compact:top-4')}>
              <Card size="sm">
                <CardContent>
                  <form className="grid gap-3" onSubmit={async (event) => {
                    event.preventDefault();
                    if (await run(input)) setInput('');
                  }}>
                    <Textarea aria-label="Investigation question" placeholder="What changed at Bastogne?" value={input}
                      className="min-h-24 bg-background text-sm" maxLength={1200} readOnly={Boolean(pending)}
                      onChange={(event) => setInput(event.target.value)} />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Button type="submit" disabled={!input.trim() || Boolean(pending)}>
                        {pending ? <LoaderCircle className="motion-safe:animate-spin" /> : <Search />}Investigate
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>

              <Collapsible className="group/examples overflow-hidden rounded-md border bg-card">
                <CollapsibleTrigger asChild>
                  <Button variant="ghost" className="w-full justify-between px-3 text-ui font-medium">
                    Try an example <ChevronDown className="transition-transform group-data-[state=open]/examples:rotate-180" />
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent className="divide-y border-t">
                  {examples.map((example) => (
                    <Pressable key={example.question} disabled={Boolean(pending)} onClick={() => void run(example.question, example.playhead)}
                      className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm hover:bg-accent disabled:opacity-50">
                      <span className="min-w-0 flex-1">{example.question}</span>
                      <time dateTime={example.playhead} className="t shrink-0 text-ui text-text-secondary">{example.playhead}</time>
                      <ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-text-secondary" />
                    </Pressable>
                  ))}
                </CollapsibleContent>
              </Collapsible>

              {turns.length > 0 && (
                <Collapsible className="group/history overflow-hidden rounded-md border bg-card">
                  <CollapsibleTrigger asChild>
                    <Button variant="ghost" className="w-full justify-start gap-2 px-3 text-ui font-medium">
                      History <span className="t text-text-secondary">{turns.length}</span>
                      <ChevronDown className="ml-auto transition-transform group-data-[state=open]/history:rotate-180" />
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="divide-y border-t">
                    {[...turns].reverse().map((item) => (
                      <Pressable key={item.id} aria-pressed={selected === item.id} onClick={() => setSelected(item.id)}
                        className="grid w-full gap-1 px-3 py-2.5 text-left text-ui hover:bg-accent aria-pressed:bg-accent">
                        <span className="line-clamp-2 wrap-anywhere">{item.question}</span>
                        <time className="t text-text-secondary">{item.playhead}</time>
                      </Pressable>
                    ))}
                  </CollapsibleContent>
                </Collapsible>
              )}
            </aside>

            {hasResultArea && <section aria-label="Investigation results" className="grid min-w-0 gap-4">
              {error && <Alert variant="destructive"><CircleAlert /><AlertTitle>Investigation unavailable</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
              {pending && (
                <p role="status" className="flex items-center gap-2 rounded-md border bg-card px-4 py-3 text-sm text-text-secondary">
                  <LoaderCircle aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" />
                  Reading reports as of {playhead}…
                </p>
              )}
            {turn && (
              <>
                <Card>
                  <CardHeader className="grid gap-2">
                    <CardTitle className="wrap-anywhere"><h2 ref={resultHeading} tabIndex={-1}>{turn.question}</h2></CardTitle>
                    {turn.playhead !== playhead && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-ui text-text-secondary">
                        <span>Result as of <time className="t">{turn.playhead}</time></span>
                        <Button size="sm" variant="outline" disabled={Boolean(pending)} onClick={() => void run(turn.question)}>
                          <ArrowDownRight />Run at {playhead}
                        </Button>
                      </div>
                    )}
                  </CardHeader>
                  <CardContent><AnalysisAnswer result={turn.result} onReference={openReference} /></CardContent>
                </Card>
                {turn.result.views.map((view, index) => (
                  <ResultView key={`${turn.id}-${index}`} view={view} onReference={openReference} />
                ))}
                {turn.result.trace.length > 0 && (
                  <Collapsible className="group/reads rounded-md border bg-card">
                    <CollapsibleTrigger asChild>
                      <Button variant="ghost" className="w-full justify-start gap-2 text-ui">
                        Data reads <span className="t text-text-secondary">{turn.result.trace.length}</span>
                        <ChevronDown className="ml-auto transition-transform group-data-[state=open]/reads:rotate-180" />
                      </Button>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <ol className="grid gap-2 border-t p-3 text-ui text-text-secondary">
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
            </section>}
          </div>
        </div>
      </main>
      <ReferenceDialog reference={opened} open={referenceOpen} onClose={() => setReferenceOpen(false)}
        restoreFocus={() => referenceTrigger.current?.focus({ preventScroll: true })} />
    </div>
  );
}
