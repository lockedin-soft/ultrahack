import { forwardRef, type ReactNode } from 'react';
import { Maximize2, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

/**
 * One preview in the incident's tile strip: a header strip with an icon, a title and a count, and a body that scrolls on its own.
 * The expand button opens the same content full size in a dialog.
 */
export const PreviewTile = forwardRef<HTMLElement, {
  id: string;
  title: string;
  hideTitle?: boolean;
  icon: LucideIcon;
  count?: number;
  countVariant?: 'count' | 'conflict-count';
  meta?: ReactNode;
  /** A control in the header strip, before the expand button. */
  action?: ReactNode;
  className?: string;
  /** Padding off: the body fills the tile edge to edge (maps, diagrams). */
  flush?: boolean;
  children: ReactNode;
  expanded?: ReactNode;
}>(function PreviewTile({ id, title, hideTitle, icon: Icon, count, countVariant = 'count', meta, action, className, flush, children, expanded }, ref) {
  const headingId = `${id}-title`;
  return (
    <section ref={ref} id={id} aria-labelledby={headingId}
      className={cn('tile flex min-h-0 flex-col overflow-hidden rounded-lg', className)}>
      <header className="flex items-center gap-2 border-b bg-strip py-2 pr-2 pl-3">
        {!hideTitle && <Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />}
        <h2 id={headingId} className={hideTitle ? 'sr-only' : 'truncate text-base font-medium tracking-tight'}>{title}</h2>
        {count !== undefined && <Badge variant={countVariant} className="text-ui">{count}</Badge>}
        <span className="ml-auto truncate text-ui text-text-secondary">{meta}</span>
        {action}
        {expanded && (
          <Dialog>
            <DialogTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label={`Expand ${title}`}><Maximize2 /></Button>
            </DialogTrigger>
            <DialogContent className="font-display-scope flex h-[min(88dvh,--spacing(220))] flex-col gap-0 overflow-hidden p-0 narrow:max-w-[min(92vw,--spacing(300))]">
              <DialogHeader className="flex-row items-center gap-2 border-b bg-strip px-4 py-3 pr-12">
                <Icon aria-hidden="true" className="size-4 text-primary" />
                <DialogTitle className="font-heading text-lg">{title}</DialogTitle>
                {count !== undefined && <Badge variant={countVariant} className="text-ui">{count}</Badge>}
                <DialogDescription className="sr-only">{title}, full view</DialogDescription>
              </DialogHeader>
              <div className="min-h-0 flex-1 overflow-y-auto">{expanded}</div>
            </DialogContent>
          </Dialog>
        )}
      </header>
      <div className={cn('min-h-0 flex-1 overflow-y-auto', !flush && 'p-3')}>{children}</div>
    </section>
  );
});
