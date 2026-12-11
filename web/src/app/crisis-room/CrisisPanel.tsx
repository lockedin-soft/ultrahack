import { useId, type ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export type CrisisPanelProps = {
  title: string;
  /** A quiet line under the content, for example the unit of the times. */
  footnote?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
};

/** A titled section of the crisis room: an uppercase label, the content, and an optional footnote. */
export function CrisisPanel({ title, footnote, children, className, contentClassName }: CrisisPanelProps) {
  const titleId = useId();
  return (
    <Card role="region" aria-labelledby={titleId} className={cn('min-w-0 gap-3 rounded-md py-5 [--card-spacing:--spacing(5)] wall:[--card-spacing:--spacing(6)]', className)}>
      <CardHeader className="border-b pb-3">
        <CardTitle id={titleId} className="text-base font-normal tracking-wide text-text-secondary uppercase wall:text-title">
          <h2>{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className={cn('min-h-0 flex-1', contentClassName)}>{children}</CardContent>
      {footnote && <p className="px-(--card-spacing) text-ui text-text-tertiary wall:text-lg">{footnote}</p>}
    </Card>
  );
}
