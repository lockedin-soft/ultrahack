import { useId } from 'react';
import { CircleAlertIcon, LoaderCircleIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { cn } from '@/lib/utils';
import { BriefHeadline } from './BriefHeadline';
import { ChangeStrip } from './ChangeStrip';
import { CRISIS_METRICS } from './crisis-metrics';
import { CrisisMetricStrip } from './CrisisMetricStrip';
import { CrisisPanel } from './CrisisPanel';
import { CrisisRoomTopBar } from './CrisisRoomTopBar';
import { useCrisisRoom, type CrisisRoomSource } from './data/source';
import { GridSchematic } from './GridSchematic';
import { LocationTable } from './LocationTable';
import { PriorityList } from './PriorityList';
import type { CrisisMetricDef } from './types';

export type CrisisRoomProps = {
  /** Where the brief comes from. Keep the same object between renders, or the brief loads again. */
  source: CrisisRoomSource;
  /** The key figures. Default CRISIS_METRICS. */
  metrics?: CrisisMetricDef[];
  className?: string;
};

/**
 * The crisis room wall: the coordinator's one-line brief, the key figures, the grid situation, the reported locations,
 * the response priorities and the latest significant changes. Sized for a 1920 × 1080 wall from the wall breakpoint, in three columns from full;
 * below it the sections stack.
 */
export function CrisisRoom({ source, metrics = CRISIS_METRICS, className }: CrisisRoomProps) {
  const state = useCrisisRoom(source);
  const headlineId = useId();

  return (
    // font-display-scope: the crisis room follows the design reference, set in the display font (Outfit).
    <main aria-labelledby={headlineId} className={cn('font-display-scope flex min-h-dvh flex-col gap-5 bg-background px-4 pb-6 narrow:px-8 full:px-10 wall:gap-6 wall:px-12 wall:pb-12', className)}>
      {state.status === 'loading' && (
        <Empty role="status" className="flex-1">
          <EmptyHeader>
            <EmptyMedia variant="icon"><LoaderCircleIcon className="animate-spin" /></EmptyMedia>
            <EmptyTitle id={headlineId}>Loading the crisis room</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}
      {state.status === 'error' && (
        <Alert variant="destructive" className="mt-6">
          <CircleAlertIcon />
          <AlertTitle id={headlineId}>The crisis room could not be loaded</AlertTitle>
          <AlertDescription>{state.error.message}</AlertDescription>
        </Alert>
      )}
      {state.status === 'ready' && (() => {
        const { brief } = state;
        return (
          <>
            <CrisisRoomTopBar breadcrumb={brief.breadcrumb} dataNotice={brief.dataNotice} reportAt={brief.reportAt} now={brief.now} timeZone={brief.timeZone} />
            <BriefHeadline id={headlineId} eyebrow={brief.eyebrow} headline={brief.headline} summary={brief.summary} />
            <CrisisMetricStrip metrics={metrics} values={brief.metrics} />
            <div className="grid flex-1 gap-5 full:grid-cols-3 wall:gap-6">
              <CrisisPanel title="Grid situation" footnote="Schematic · numbers match the table">
                <GridSchematic nodes={brief.schematic.nodes} lines={brief.schematic.lines} locations={brief.locations} />
              </CrisisPanel>
              <CrisisPanel title="Reported locations" footnote={`Report times · ${brief.timeZone}`}>
                <LocationTable locations={brief.locations} />
              </CrisisPanel>
              <CrisisPanel title="Response priorities">
                <PriorityList priorities={brief.priorities} />
              </CrisisPanel>
            </div>
            <CrisisPanel title="Significant changes">
              <ChangeStrip changes={brief.changes} />
            </CrisisPanel>
          </>
        );
      })()}
    </main>
  );
}
