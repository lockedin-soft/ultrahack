import { useId, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * One tile of the wall view: a titled panel, sized for reading from across the room.
 * The body fills the tile and clips what does not fit, so the wall never scrolls.
 */
export function WallTile({ icon: Icon, title, aside, children, className, bodyClassName }: {
  icon?: LucideIcon;
  title: string;
  /** After the title: a count, a badge or a short note. */
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn('tile flex min-h-0 flex-col overflow-hidden rounded-lg', className)}>
      <header className="flex shrink-0 items-center gap-2.5 border-b bg-strip px-4 py-2.5">
        {Icon && <Icon aria-hidden="true" className="size-5 shrink-0 text-primary" />}
        <h2 id={id} className="font-heading text-xl">{title}</h2>
        {aside && <div className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">{aside}</div>}
      </header>
      <div className={cn('min-h-0 flex-1 overflow-hidden', bodyClassName)}>{children}</div>
    </section>
  );
}
