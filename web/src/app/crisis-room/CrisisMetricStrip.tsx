import { cn } from '@/lib/utils';
import type { CrisisMetricDef, CrisisMetricId } from './types';

const TONE: Record<CrisisMetricDef['tone'], string> = {
  neutral: 'text-foreground',
  out: 'text-op-out-foreground',
  conflict: 'text-iq-conflict',
};

export type CrisisMetricProps = { metric: CrisisMetricDef; value: number; className?: string };

/** One key figure: icon, number and label, read as "3 Open incidents". A figure of 0 drops its colour. */
export function CrisisMetric({ metric, value, className }: CrisisMetricProps) {
  const Icon = metric.icon;
  const tone = value ? TONE[metric.tone] : TONE.neutral;
  return (
    <p className={cn('flex min-w-0 items-center gap-3 wall:gap-4', className)}>
      <Icon aria-hidden="true" className={cn('size-6 shrink-0 wall:size-8', metric.tone === 'neutral' ? 'text-text-secondary' : tone)} />
      <span className={cn('t text-display font-normal wall:text-counter', tone)}>{value}</span>
      <span className="min-w-0 text-base text-balance text-text-secondary wall:text-display">{metric.label}</span>
    </p>
  );
}

export type CrisisMetricStripProps = {
  metrics: CrisisMetricDef[];
  values: Partial<Record<CrisisMetricId, number>>;
  label?: string;
  className?: string;
};

/** The key figures in one strip, in the order of the config. A missing value counts as 0. */
export function CrisisMetricStrip({ metrics, values, label = 'Key figures', className }: CrisisMetricStripProps) {
  return (
    <ul aria-label={label} className={cn('tile grid grid-cols-2 gap-y-4 rounded-lg px-5 py-4 narrow:grid-cols-4 narrow:px-6 wall:py-7', className)}>
      {metrics.map((metric, index) => (
        <li key={metric.id} className={cn('min-w-0 narrow:px-6', index > 0 ? 'narrow:border-l' : 'narrow:pl-0')}>
          <CrisisMetric metric={metric} value={values[metric.id] ?? 0} />
        </li>
      ))}
    </ul>
  );
}
