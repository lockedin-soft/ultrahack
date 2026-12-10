import { ChevronDown, GitFork, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';
import { missing, reviewAt, STAGE_LABEL, waitingOn } from './conflict-review';
import { conflictsAt, type IncidentConflict } from './model';
import { useReviews } from './review-context';

/**
 * Conflicts at `now`: two sources report one fact differently. Open ones first; settled ones fold away with their resolution.
 * Violet throughout, because a conflict is about information quality, not an alarm about equipment.
 */
export function ConflictList({ conflicts, now, open = false }: { conflicts: readonly IncidentConflict[]; now: number; open?: boolean }) {
  const { open: unresolved, settled } = conflictsAt(conflicts, now);
  if (!unresolved.length && !settled.length) return <p className="p-1 text-muted-foreground">No conflicts so far.</p>;
  return (
    <div className="grid gap-3">
      {unresolved.length ? (
        <ul className="grid gap-2">
          {unresolved.map((conflict) => <li key={conflict.id}><ConflictCard conflict={conflict} open={open} /></li>)}
        </ul>
      ) : <p className="px-1 text-xs text-muted-foreground">No open conflicts.</p>}
      {settled.length > 0 && (
        <Collapsible defaultOpen={open} className="group/settled">
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="w-full justify-between">
              <span>Settled <span className="t text-muted-foreground">{settled.length}</span></span>
              <ChevronDown className="transition-transform group-data-[state=open]/settled:rotate-180" />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-2 grid gap-2">
              {settled.map((conflict) => <li key={conflict.id}><ConflictCard conflict={conflict} settled /></li>)}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

function ConflictCard({ conflict, open = false, settled = false }: { conflict: IncidentConflict; open?: boolean; settled?: boolean }) {
  const { events, people, now, actingAs, openConflict } = useReviews();
  const review = reviewAt(conflict, events, people, now);
  const yours = waitingOn(review, actingAs);
  return (
    <Collapsible defaultOpen={open} className={cn('group/conflict rounded-md border bg-card', settled ? 'border-border' : 'border-iq-conflict/40')}>
      <div className="flex items-start gap-3 p-3">
        <span aria-hidden="true" className={cn('mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-sm border',
          settled ? 'text-muted-foreground' : 'border-iq-conflict/40 text-iq-conflict')}>
          <GitFork className="size-4 rotate-180" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="text-ui font-semibold text-foreground">{conflict.subject}</p>
            <Badge variant={settled ? 'unknown' : 'conflict'} shape="square" size="tag" className="shrink-0">
              {settled ? `Settled ${conflict.resolvedAt}` : 'Unresolved'}
            </Badge>
          </div>
          <p className="mt-0.5 text-2xs text-muted-foreground">{conflict.property}</p>
          <p className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-ui">
            <span className={cn('t max-w-full min-w-0 break-words', settled ? 'text-text-tertiary line-through' : 'text-foreground')}>{conflict.reports[0].value}</span>
            <span className={cn('text-2xs', settled ? 'text-muted-foreground' : 'text-iq-conflict')}>vs</span>
            <span className="t max-w-full min-w-0 break-words text-foreground">{conflict.reports[1].value}</span>
          </p>
          {settled && conflict.resolution && <p className="mt-1.5 text-xs text-text-tertiary">{conflict.resolution}</p>}
          {!settled && (
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-muted-foreground">
              <span className="text-iq-conflict">{STAGE_LABEL[review.stage]}</span>
              <span className="flex items-center gap-1"><Users aria-hidden="true" className="size-3" />{review.participants.length} in review</span>
              {review.proposal && <span className="t text-text-secondary">{review.agreed.length} of {review.quorum} agree</span>}
              <span>{missing(review)}</span>
              {yours && <Badge variant="notification" size="sm">{yours}</Badge>}
            </p>
          )}
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <Button variant={settled ? 'outline' : 'secondary'} size="xs" onClick={() => openConflict(conflict.id)}>
              <Users />{settled ? 'Open review' : 'Join review'}
            </Button>
            <CollapsibleTrigger asChild>
              <Button variant="outline" size="xs">
                Evidence <ChevronDown className="transition-transform group-data-[state=open]/conflict:rotate-180" />
              </Button>
            </CollapsibleTrigger>
          </div>
        </div>
      </div>
      <CollapsibleContent>
        <div className="grid gap-2 border-t border-iq-conflict/25 p-3">
          {conflict.reports.map((report, index) => (
            <div key={index} className="tile rounded-sm px-3 py-2">
              <p className="text-2xs text-muted-foreground">Source {index === 0 ? 'A' : 'B'} · <span className="t">{report.at}</span></p>
              <p className="mt-1 text-ui font-semibold text-foreground">{report.value}</p>
              <p className="mt-0.5 text-2xs break-words text-text-tertiary">{report.source}</p>
            </div>
          ))}
          {(conflict.impact || conflict.suggestion) && (
            <div className="grid gap-1 text-xs">
              {conflict.impact && <p className="text-text-tertiary"><span className="text-muted-foreground">Why it matters · </span>{conflict.impact}</p>}
              {conflict.suggestion && !settled && <p className="text-text-secondary"><span className="text-iq-conflict">Suggested · </span>{conflict.suggestion}</p>}
            </div>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
