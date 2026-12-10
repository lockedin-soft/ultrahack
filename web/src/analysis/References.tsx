import { CitationPreview } from '@/components/CitationPreview';
import type { SourceCitation } from '@/app/winter-storm/citations';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { reportTime } from '@/map/winter-storm-facts';
import type { AnalysisReference, AnalysisResult, AnalysisSource } from './analysis-api';

export type OpenReference = (id: string, trigger: HTMLButtonElement) => void;

export const toolLabels: Record<string, string> = {
  query_facts: 'Projected facts',
  inspect_fact: 'Fact evidence',
  search_reports: 'Source reports',
  query_incidents: 'Incident records',
  find_assets: 'Grid asset register',
  neighbors: 'Grid connections',
};

export function ReferenceButton({ id, onReference }: { id: string; onReference: OpenReference }) {
  return (
    <Button type="button" variant="inline-link" aria-haspopup="dialog" aria-label={`Open reference ${id}`}
      onClick={(event) => onReference(id, event.currentTarget)}>[{id}]</Button>
  );
}

export function AnalysisAnswer({ result, onReference }: { result: AnalysisResult; onReference: OpenReference }) {
  const cited = new Set(result.answer_reference_ids);
  const parts = result.answer.split(/(\[R\d+\])/g);
  const unlinked = result.answer_reference_ids.filter((id) => !parts.includes(`[${id}]`));
  return (
    <div className="grid gap-3">
      <p className="whitespace-pre-wrap break-words text-ui leading-relaxed text-text-secondary">
        {parts.map((part, index) => {
          const id = part.slice(1, -1);
          return cited.has(id) && part === `[${id}]`
            ? <ReferenceButton key={index} id={id} onReference={onReference} />
            : part;
        })}
      </p>
      {unlinked.length > 0 && (
        <div className="flex flex-wrap items-baseline gap-2 text-xs text-muted-foreground" role="group" aria-label="Answer references">
          <span>References</span>
          {unlinked.map((id) => <ReferenceButton key={id} id={id} onReference={onReference} />)}
        </div>
      )}
    </div>
  );
}

function sourceCitation(source: AnalysisSource, reference: AnalysisReference): SourceCitation {
  return {
    label: reference.label,
    at: source.reported_at ? reportTime(source.reported_at) : reference.read_at,
    visibleThrough: reference.read_at,
    path: source.path ?? undefined,
    locator: source.locator ?? undefined,
    quote: source.quote,
  };
}

function SourceDetails({ source, reference }: { source: AnalysisSource; reference: AnalysisReference }) {
  const title = source.path?.split('/').at(-1) || 'Original excerpt';
  const date = source.reported_at;
  const detail = [source.path !== title && source.path, source.locator, date && reportTime(date)].filter(Boolean).join(' · ');
  return (
    <article className="grid gap-2 rounded-md border bg-background p-3">
      <div className="grid gap-1">
        <h3 className="break-all font-heading font-medium">{title}</h3>
        {detail && <p className="break-all text-xs text-muted-foreground">{detail}</p>}
      </div>
      {source.quote && <blockquote className="whitespace-pre-wrap break-words border-l pl-3 text-ui text-text-secondary">{source.quote}</blockquote>}
      {!source.path?.startsWith('grid/') && (
        <CitationPreview citation={sourceCitation(source, reference)} className="justify-self-start" />
      )}
    </article>
  );
}

export function ReferenceDialog({ reference, open, onClose, restoreFocus }: {
  reference: AnalysisReference | undefined;
  open: boolean;
  onClose: () => void;
  restoreFocus: () => void;
}) {
  const basis = reference?.count_basis;
  const sources = basis?.sources ?? (reference?.source ? [reference.source] : []);
  const source = reference?.source;
  const onCloseAutoFocus = (event: Event) => { event.preventDefault(); restoreFocus(); };
  if (reference && !basis && source && !source.path?.startsWith('grid/')) {
    return <CitationPreview citation={sourceCitation(source, reference)} open={open}
      onOpenChange={(next) => { if (!next) onClose(); }} onCloseAutoFocus={onCloseAutoFocus} />;
  }
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-dvh overflow-y-auto narrow:max-w-lg"
        onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader className="pr-8">
          <DialogTitle>Reference {reference?.id} · {reference?.label}</DialogTitle>
          <DialogDescription>
            {reference && `${toolLabels[reference.tool] ?? reference.tool} · Replay at ${reference.read_at} Brussels`}
          </DialogDescription>
        </DialogHeader>
        {reference && sources.length > 0 && (
          <section aria-label="Original sources" className="grid gap-2">
            {sources.map((source) => (
              <SourceDetails key={JSON.stringify([source.path, source.locator, source.quote])} source={source} reference={reference} />
            ))}
          </section>
        )}
        {basis && basis.cited < basis.count && basis.cited > 0 && (
          <p className="text-ui text-muted-foreground">Original sources are available for {basis.cited} of {basis.count} counted facts.</p>
        )}
        {basis && basis.total_sources > sources.length && (
          <p className="text-ui text-muted-foreground">Showing {sources.length} of {basis.total_sources} sources.</p>
        )}
        {sources.length === 0 && <p className="text-ui text-muted-foreground">No original source is attached to this replay reference.</p>}
      </DialogContent>
    </Dialog>
  );
}
