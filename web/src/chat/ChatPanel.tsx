import { useEffect, useId, useRef, useState, type Ref } from 'react';
import { ChevronRight, DownloadIcon, SendIcon, SparkleIcon, XIcon } from 'lucide-react';
import type { SourceCitation } from '@/app/winter-storm/citations';
import { CitationPreview } from '@/components/CitationPreview';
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
import { Pressable } from '@/components/ui/pressable';

export type TextAnswer = {
  sentences: readonly { text: string; refs: readonly string[] }[];
  sources: Readonly<Record<string, SourceCitation>>;
};
type FileAnswer = { file: { name: string; blob: Blob } };
export type ChatAnswer = TextAnswer | FileAnswer;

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
  playhead: string;
  onAsk: (question: string, signal: AbortSignal, previousQuestions: string[]) => Promise<ChatAnswer>;
};

type Turn = { id: number; question: string; playhead: string; answer?: ChatAnswer; failed?: boolean };

export function ChatPanel({ id, open, onClose, panelRef, labels, suggestions, playhead, onAsk }: ChatPanelProps) {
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
    setTurns((current) => [...current, { id, question: trimmed, playhead }]);

    try {
      const previousQuestions = turns
        .filter((turn) => turn.playhead === playhead && turn.answer && !('file' in turn.answer))
        .slice(-4)
        .map((turn) => turn.question);
      const answer = await onAsk(trimmed, controller.signal, previousQuestions);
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
                  className="h-auto min-h-6 max-w-full rounded-full border-border bg-transparent py-1 text-left text-xs whitespace-normal wrap-anywhere hover:bg-accent">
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
          {answer && ('file' in answer
            ? <FileReply file={answer.file} />
            : <TextReply answer={answer} sourcesLabel={labels.sources} />)}
        </MessageContent>
      </Message>
    </MessageGroup>
  );
}

function FileReply({ file }: FileAnswer) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file.blob]);

  return url && (
    <Button asChild size="sm" variant="outline" className="self-start">
      <a href={url} download={file.name}>
        <DownloadIcon aria-hidden="true" />
        Download {file.name}
      </a>
    </Button>
  );
}

function TextReply({ answer, sourcesLabel }: { answer: TextAnswer; sourcesLabel: string }) {
  const { sources } = answer;
  const sourcesHeading = useId();
  const order = [...new Set(answer.sentences.flatMap(({ refs }) => refs))]
    .filter((ref) => Object.hasOwn(sources, ref));

  return (
    <>
      <Bubble variant="ghost">
        <BubbleContent aria-live="polite" className="whitespace-pre-wrap wrap-anywhere text-ui text-foreground">
          {answer.sentences.map(({ text, refs }, index) => (
            <span key={index}>{text}{refs.map((ref) => {
              const number = order.indexOf(ref) + 1;
              if (!number) return null;
              const source = sources[ref];
              return (
                <CitationPreview key={ref} citation={source} side="left" trigger={(
                  <Button variant="outline" size="xs" className="t ml-1 align-baseline"
                    aria-label={`Preview source ${number} for ${source.label}`}>
                    {number}
                  </Button>
                )} />
              );
            })}</span>
          ))}
        </BubbleContent>
      </Bubble>
      {order.length > 0 && (
        <>
          <Separator />
          <h3 id={sourcesHeading} className="text-xs text-text-secondary">{sourcesLabel}</h3>
          <ol aria-labelledby={sourcesHeading} className="m-0 flex list-none flex-col gap-1 p-0">
            {order.map((ref, index) => (
              <li key={ref}>
                <CitationPreview citation={sources[ref]} side="left" trigger={(
                  <Pressable className="grid min-h-9 w-full grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-2 rounded-sm px-2 py-1 text-left text-xs hover:bg-accent">
                    <span className="t text-muted-foreground">[{index + 1}]</span>
                    <time className="t text-text-secondary">{sources[ref].at}</time>
                    <span className="wrap-anywhere">{sources[ref].label}</span>
                    <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  </Pressable>
                )} />
              </li>
            ))}
          </ol>
        </>
      )}
    </>
  );
}
