import { useState } from 'react';
import { ArrowRight, CircleCheck, GitFork } from 'lucide-react';
import { CitationPreview } from '@/components/CitationPreview';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { known, type Incident, type IncidentConflict } from './model';
import { useReviews } from './review-context';

export function ConflictRoom({ conflictId, onClose, onOpenIncident }: {
  conflictId?: string;
  onClose: () => void;
  onOpenIncident: (id: string) => void;
}) {
  const { crisis, now } = useReviews();
  const incident = crisis.incidents.find(({ conflicts }) => conflicts.some(({ id }) => id === conflictId));
  const conflict = incident?.conflicts.find(({ id }) => id === conflictId) ?? crisis.conflicts.find(({ id }) => id === conflictId);
  return (
    <Sheet open={Boolean(conflict)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="right" className="font-display-scope w-full gap-0 overflow-y-auto p-0 data-[side=right]:narrow:max-w-xl">
        {conflict && <Room key={conflict.id} conflict={conflict} incident={incident} now={now}
          onOpenIncident={(id) => { onClose(); onOpenIncident(id); }} />}
      </SheetContent>
    </Sheet>
  );
}

function Room({ incident, conflict, now, onOpenIncident }: {
  incident?: Incident; conflict: IncidentConflict; now: number; onOpenIncident: (id: string) => void;
}) {
  const [version, setVersion] = useState<'A' | 'B' | ''>('');
  const [note, setNote] = useState('');
  const [previewResolution, setPreviewResolution] = useState<{ version: 'A' | 'B'; value: string; note: string }>();
  const resolvedAt = conflict.resolvedAt && known(conflict.resolvedAt, now) ? conflict.resolvedAt : undefined;
  const openedAt = conflict.openedAt ?? conflict.reports.map(({ at }) => at).sort().at(-1);
  const canChoose = !resolvedAt && !previewResolution;
  const reportCards = conflict.reports.map((report, index) => {
    const option = index === 0 ? 'A' : 'B';
    const details = (
      <span className="grid min-w-0 content-start gap-1">
        <span className="flex flex-wrap items-baseline gap-x-2 text-ui text-text-secondary">
          Version {option}{report.at !== report.value && <time className="t">{report.at}</time>}
        </span>
        <span className="t text-title leading-tight wrap-anywhere text-foreground">{report.value}</span>
        <span className="text-ui wrap-anywhere text-text-tertiary">{report.source}</span>
      </span>
    );
    return (
      <div key={option} data-selected={!resolvedAt && version === option}
        className="grid content-start rounded-md border bg-card data-[selected=true]:border-primary/60">
        {canChoose ? (
          <label className="grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-start gap-2 rounded-md p-3 hover:bg-accent">
            <RadioGroupItem value={option} className="mt-0.5" />
            {details}
          </label>
        ) : <div className="p-3">{details}</div>}
        {report.citation && <CitationPreview citation={report.citation} className="mx-3 mb-3 justify-self-start" />}
      </div>
    );
  });
  return (
    <div className="grid gap-4 pb-6">
      <SheetHeader className="gap-2 border-b bg-strip px-4 pt-4 pb-3 pr-12">
        <p className="flex items-center gap-1.5 text-2xs text-iq-conflict">
          <GitFork aria-hidden="true" className="size-3.5" />Conflict · {incident?.title ?? 'Crisis-wide'}
        </p>
        <SheetTitle className="font-heading text-lg leading-snug">{conflict.subject}: {conflict.property.toLowerCase()}</SheetTitle>
        <SheetDescription className="flex flex-wrap items-center gap-2 text-2xs">
          {resolvedAt
            ? <Badge variant="normal" shape="square" size="tag"><CircleCheck />Resolved {resolvedAt}</Badge>
            : previewResolution
            ? <Badge variant="normal" shape="square" size="tag"><CircleCheck />Resolved in preview</Badge>
            : <Badge variant="conflict" shape="square" size="tag">Open</Badge>}
          {resolvedAt && conflict.resolvedBy && <span>by {conflict.resolvedBy}</span>}
        </SheetDescription>
      </SheetHeader>
      <section aria-label="Two versions" className="grid gap-2 px-4">
        {canChoose ? (
          <>
            <h3 id="conflict-versions" className="text-sm font-medium">Choose a version</h3>
            <RadioGroup aria-labelledby="conflict-versions" value={version}
              onValueChange={(value) => setVersion(value === 'B' ? 'B' : 'A')} className="compact:grid-cols-2">
              {reportCards}
            </RadioGroup>
          </>
        ) : <div className="grid gap-2 compact:grid-cols-2">{reportCards}</div>}
        {resolvedAt ? (
          <div className="grid gap-1.5 rounded-md border border-op-normal/50 bg-card p-3">
            <h3 className="text-ui font-semibold text-foreground">Resolved at <span className="t">{resolvedAt}</span> by {conflict.resolvedBy ?? 'Operator'}</h3>
            {conflict.resolution && <p className="text-ui text-text-secondary">“{conflict.resolution}”</p>}
          </div>
        ) : previewResolution ? (
          <div className="grid gap-2 rounded-md border border-op-normal/50 bg-card p-3">
            <div role="status" className="grid gap-1 text-sm wrap-anywhere">
              <p><span className="sr-only">Resolved in preview. </span>Accepted version {previewResolution.version} <span className="t font-medium">{previewResolution.value}</span></p>
              <p className="whitespace-pre-wrap text-text-secondary">{previewResolution.note}</p>
            </div>
            <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => setPreviewResolution(undefined)}>Undo preview resolution</Button>
          </div>
        ) : (
          <form className="grid gap-2 rounded-md border bg-card p-3" onSubmit={(event) => {
            event.preventDefault();
            const reason = note.trim();
            if (!version || !reason) return;
            const { value } = conflict.reports[version === 'A' ? 0 : 1];
            setPreviewResolution({ version, value, note: reason });
          }}>
            <label htmlFor="conflict-resolution-note" className="text-sm font-medium">Resolution note</label>
            <Textarea id="conflict-resolution-note" className="min-h-24 bg-background text-sm"
              placeholder="Why did you choose this version?" value={note} onChange={(event) => setNote(event.target.value)} />
            <Button type="submit" size="sm" className="justify-self-end" disabled={!version || !note.trim()}>Resolve in preview</Button>
          </form>
        )}
      </section>
      <section aria-labelledby="room-history" className="mx-4 grid gap-2">
        <h3 id="room-history" className="text-2xs font-bold tracking-wide text-muted-foreground uppercase">History</h3>
        <ol className="grid gap-2 border-l pl-3 text-2xs text-text-secondary">
          <li><span className="t mr-2 text-muted-foreground">{openedAt}</span>Raised: two sources report different values.</li>
          {resolvedAt && <li><span className="t mr-2 text-muted-foreground">{resolvedAt}</span>{conflict.resolvedBy ?? 'Operator'} resolved it{conflict.resolution ? `: ${conflict.resolution}` : '.'}</li>}
        </ol>
      </section>
      {incident && (
        <div className="px-4"><Button size="sm" variant="ghost" onClick={() => onOpenIncident(incident.id)}>Open the incident<ArrowRight /></Button></div>
      )}
    </div>
  );
}
