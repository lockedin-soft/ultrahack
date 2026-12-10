import { ArrowRight, CircleCheck, GitFork } from 'lucide-react';
import { CitationPreview } from '@/components/CitationPreview';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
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
        {conflict && <Room conflict={conflict} incident={incident} now={now}
          onOpenIncident={(id) => { onClose(); onOpenIncident(id); }} />}
      </SheetContent>
    </Sheet>
  );
}

function Room({ incident, conflict, now, onOpenIncident }: {
  incident?: Incident; conflict: IncidentConflict; now: number; onOpenIncident: (id: string) => void;
}) {
  const resolvedAt = conflict.resolvedAt && known(conflict.resolvedAt, now) ? conflict.resolvedAt : undefined;
  const openedAt = conflict.openedAt ?? conflict.reports.map(({ at }) => at).sort().at(-1);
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
            : <Badge variant="conflict" shape="square" size="tag">Open</Badge>}
          {resolvedAt && conflict.resolvedBy && <span>by {conflict.resolvedBy}</span>}
        </SheetDescription>
      </SheetHeader>
      <section aria-label="Two versions" className="grid gap-2 px-4">
        {!resolvedAt && <h3 className="text-2xs font-bold tracking-wide text-muted-foreground uppercase">Two versions</h3>}
        <div className="grid gap-2 compact:grid-cols-2">
          {conflict.reports.map((report, index) => (
            <div key={index} className="grid content-start gap-1.5 rounded-md border bg-card p-3">
              <p className="text-2xs text-muted-foreground">Version {index === 0 ? 'A' : 'B'} · <span className="t">{report.at}</span></p>
              <p className="t text-title leading-tight text-foreground">{report.value}</p>
              <p className="text-2xs break-words text-text-tertiary">{report.source}</p>
              {report.citation && <CitationPreview citation={report.citation} className="mt-1 justify-self-start" />}
            </div>
          ))}
        </div>
        {resolvedAt ? (
          <div className="grid gap-1.5 rounded-md border border-op-normal/50 bg-card p-3">
            <h3 className="text-ui font-semibold text-foreground">Resolved at <span className="t">{resolvedAt}</span> by {conflict.resolvedBy ?? 'Operator'}</h3>
            {conflict.resolution && <p className="text-ui text-text-secondary">“{conflict.resolution}”</p>}
          </div>
        ) : <p className="rounded-md border border-dashed px-3 py-2 text-2xs text-muted-foreground">This replay shows the recorded conflict evidence.</p>}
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
