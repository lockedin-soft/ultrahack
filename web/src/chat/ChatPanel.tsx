import { useEffect, useRef, useState, type Ref } from 'react';
import { FileTextIcon, SendIcon, SparkleIcon, XIcon } from 'lucide-react';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Message, MessageContent, MessageGroup } from '@/components/ui/message';
import {
  MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem,
  MessageScrollerProvider, MessageScrollerViewport,
} from '@/components/ui/message-scroller';
import { Separator } from '@/components/ui/separator';

type CitedText = { text: string; refs: readonly string[] };

type TextAnswer = {
  sources: Readonly<Record<string, { label: string; time: string }>>;
} & (
  | { sentences: readonly CitedText[] }
  | { report: { title: string; context: string; sections: readonly (CitedText & { title: string })[] } }
);

export type ChatAnswer = TextAnswer | { file: { name: string; description: string } };

export type ChatPanelProps = {
  id: string;
  open: boolean;
  onClose: () => void;
  panelRef?: Ref<HTMLElement>;
  labels: {
    title: string;
    close: string;
    conversation: string;
    intro: string;
    suggestions: string;
    input: string;
    placeholder: string;
    send: string;
    loading: string;
    error: string;
    sources: string;
  };
  suggestions: readonly string[];
  onAsk: (question: string, signal: AbortSignal) => Promise<ChatAnswer>;
};

type Turn = { id: number; question: string; answer?: ChatAnswer; failed?: boolean };

export function ChatPanel({ id, open, onClose, panelRef, labels, suggestions, onAsk }: ChatPanelProps) {
  const title = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController | null>(null);
  const nextId = useRef(0);
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) title.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => () => request.current?.abort(), []);

  async function send(question: string) {
    const trimmed = question.trim();
    if (!trimmed || request.current) return;

    const id = nextId.current++;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setText('');
    setTurns((current) => [...current, { id, question: trimmed }]);

    try {
      const answer = await onAsk(trimmed, controller.signal);
      if (!controller.signal.aborted) {
        setTurns((current) => current.map((turn) => turn.id === id ? { ...turn, answer } : turn));
      }
    } catch {
      if (!controller.signal.aborted) {
        setTurns((current) => current.map((turn) => turn.id === id ? { ...turn, failed: true } : turn));
      }
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <aside ref={panelRef} id={id} aria-labelledby={id + '-title'} className="chat-panel"
      data-open={open || undefined} inert={!open}>
      <header className="flex shrink-0 items-center justify-between gap-2 py-1 pr-1 pl-2">
        <h2 id={id + '-title'} ref={title} tabIndex={-1} className="flex items-center gap-2 text-md font-normal tracking-tight">
          <SparkleIcon aria-hidden="true" className="size-4 text-primary" />
          {labels.title}
        </h2>
        <Button type="button" variant="ghost" size="icon-sm" onClick={onClose} aria-label={labels.close}><XIcon /></Button>
      </header>
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <MessageScrollerProvider autoScroll>
          <MessageScroller className="h-auto min-h-0 flex-1">
            <MessageScrollerViewport aria-label={labels.conversation} className="px-3.5 py-3">
              <MessageScrollerContent className="gap-3.5">
                {turns.length === 0 && <p className="text-xs leading-normal text-muted-foreground">{labels.intro}</p>}
                {turns.map((turn) => (
                  <MessageScrollerItem key={turn.id} messageId={String(turn.id)} scrollAnchor>
                    <ChatTurn turn={turn} labels={labels} />
                  </MessageScrollerItem>
                ))}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </MessageScrollerProvider>
        <div className="flex flex-none flex-col gap-2 px-3.5 pt-2 pb-3">
          {suggestions.length > 0 && (
            <div role="group" aria-label={labels.suggestions} className="flex flex-wrap gap-1.5">
              {suggestions.map((question) => (
                <Button key={question} type="button" variant="outline" size="xs" onClick={() => void send(question)} disabled={busy}
                  className="h-auto min-h-6 max-w-full rounded-full border-border bg-transparent py-1 text-left whitespace-normal wrap-anywhere hover:bg-accent">
                  {question}
                </Button>
              ))}
            </div>
          )}
          <form onSubmit={(event) => { event.preventDefault(); void send(text); }}>
            <InputGroup size="lg" className="border-line-strong">
              <InputGroupInput type="text" value={text} onChange={(event) => setText(event.target.value)} maxLength={500}
                placeholder={labels.placeholder} aria-label={labels.input} className="h-full pl-3 text-ui narrow:text-ui" />
              <InputGroupAddon align="inline-end" className="pr-1.5 has-[>button]:mr-0">
                <InputGroupButton type="submit" variant="default" size="icon-sm" disabled={busy || !text.trim()} aria-label={labels.send}>
                  <SendIcon className="size-4.5" />
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </form>
        </div>
      </Card>
    </aside>
  );
}

function ChatTurn({ turn, labels }: { turn: Turn; labels: ChatPanelProps['labels'] }) {
  const { answer } = turn;
  return (
    <MessageGroup>
      <Message align="end">
        <MessageContent>
          <Bubble variant="muted" align="end"><BubbleContent>{turn.question}</BubbleContent></Bubble>
        </MessageContent>
      </Message>
      <Message>
        <MessageContent className="gap-2">
          {!answer && !turn.failed && <p role="status" className="text-xs leading-normal text-muted-foreground">{labels.loading}</p>}
          {turn.failed && <p role="alert" className="text-ui leading-normal text-op-out-foreground">{labels.error}</p>}
          {answer && ('file' in answer ? (
            <Bubble variant="outline" className="max-w-full">
              <BubbleContent role="status" className="flex items-center gap-2.5">
                <FileTextIcon aria-hidden="true" className="size-5 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="text-ui font-medium wrap-anywhere">{answer.file.name}</p>
                  <p className="text-xs text-muted-foreground">{answer.file.description}</p>
                </div>
              </BubbleContent>
            </Bubble>
          ) : <TextReply answer={answer} sourcesLabel={labels.sources} />)}
        </MessageContent>
      </Message>
    </MessageGroup>
  );
}

function TextReply({ answer, sourcesLabel }: { answer: TextAnswer; sourcesLabel: string }) {
  const passages = 'report' in answer ? answer.report.sections : answer.sentences;
  const order = [...new Set(passages.flatMap(({ refs }) => refs))];

  function citedText({ text, refs }: CitedText) {
    return <>{text}{refs.map((ref) => (
      <sup key={ref} className="t ml-0.5 text-3xs text-muted-foreground">[{order.indexOf(ref) + 1}]</sup>
    ))}</>;
  }

  return (
    <>
      {'report' in answer ? (
        <article className="overflow-hidden rounded-xl border border-border">
          <header className="border-b border-border bg-muted px-3 py-2.5">
            <h3 className="text-sm font-semibold text-foreground">{answer.report.title}</h3>
            <p className="text-xs text-muted-foreground">{answer.report.context}</p>
          </header>
          <div className="flex flex-col gap-3 px-3 py-3">
            {answer.report.sections.map((section) => (
              <section key={section.title} className="flex flex-col gap-1">
                <h4 className="text-ui font-semibold text-foreground">{section.title}</h4>
                <p className="text-ui leading-relaxed text-foreground">{citedText(section)}</p>
              </section>
            ))}
          </div>
        </article>
      ) : (
        <Bubble variant="ghost">
          <BubbleContent aria-live="polite" className="text-ui text-foreground">
            {answer.sentences.map((sentence, index) => (
              <span key={index}>{citedText(sentence)}{' '}</span>
            ))}
          </BubbleContent>
        </Bubble>
      )}
      {order.length > 0 && (
        <>
          <Separator />
          <ol aria-label={sourcesLabel} className="m-0 flex list-none flex-col gap-1 p-0">
            {order.map((ref, index) => (
              <li key={ref} className="flex gap-2 text-xs leading-normal text-muted-foreground">
                <span className="t w-5.5 flex-none">[{index + 1}]</span>
                <span className="t flex-none">{answer.sources[ref].time}</span>
                <span className="min-w-0 wrap-anywhere">{answer.sources[ref].label}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </>
  );
}
