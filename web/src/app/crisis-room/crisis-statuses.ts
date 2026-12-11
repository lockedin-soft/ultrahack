import { Activity, CircleCheck, CircleX, Clock3, FileClock, TriangleAlert } from 'lucide-react';
import type { LocationStatus, PriorityStatus, StatusDef } from './types';

/** How a reported location status shows. Colours are the operational state tokens. */
export const LOCATION_STATUS: Record<LocationStatus, StatusDef> = {
  out: { label: 'Out of service', icon: CircleX, tone: 'text-op-out-foreground', edge: 'border-op-out' },
  restricted: { label: 'Restricted', icon: TriangleAlert, tone: 'text-op-degraded-foreground', edge: 'border-op-degraded' },
  reenergized: { label: 'Re-energized', icon: CircleCheck, tone: 'text-op-normal-foreground', edge: 'border-op-normal' },
};

/** How a response priority status shows. Waiting is ochre; work under way is the crew colour (--op-info). */
export const PRIORITY_STATUS: Record<PriorityStatus, StatusDef & { highlight?: boolean }> = {
  // The one the room waits on: the card gets an ochre outline.
  'awaiting-confirmation': { label: 'Awaiting confirmation', icon: Clock3, tone: 'text-op-degraded-foreground', edge: 'border-op-degraded', highlight: true },
  'in-progress': { label: 'In progress', icon: Activity, tone: 'text-(--op-info)', edge: 'border-(--op-info)' },
  'awaiting-decision': { label: 'Awaiting decision', icon: FileClock, tone: 'text-op-degraded-foreground', edge: 'border-op-degraded' },
};
