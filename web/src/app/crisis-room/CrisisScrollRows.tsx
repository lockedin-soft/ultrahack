import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';

/** Keep the count outside the scrolling content so it stays visible as rows pass it. */
export function CrisisScrollRows({ label, children }: { label: string; children: ReactNode }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [remaining, setRemaining] = useState<number | null>(null);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    const container = viewport?.parentElement;
    if (!viewport || !content || !container) return;

    const update = () => {
      // Compare with the whole panel body so the footer cannot create overflow by itself.
      if (content.offsetHeight <= container.clientHeight) {
        setRemaining(null);
        return;
      }
      const bottom = viewport.getBoundingClientRect().top + viewport.clientHeight;
      const rows = content.querySelectorAll('tbody > tr, ol > li');
      setRemaining(Array.from(rows).filter((row) => row.getBoundingClientRect().bottom > bottom + 1).length);
    };

    const observer = new ResizeObserver(update);
    observer.observe(viewport);
    observer.observe(content);
    viewport.addEventListener('scroll', update, { passive: true });
    update();

    return () => {
      observer.disconnect();
      viewport.removeEventListener('scroll', update);
    };
  }, [children]);

  return (
    <div className="full:flex full:h-full full:flex-col">
      <div ref={viewportRef} tabIndex={0} role="group" aria-label={label}
        className="full:min-h-0 full:flex-1 full:overflow-y-auto">
        <div ref={contentRef}>{children}</div>
      </div>
      {remaining !== null && (
        <div className="hidden min-h-6 shrink-0 items-end justify-end full:flex">
          {remaining > 0 && (
            <Badge variant="count">{remaining} more<span className="sr-only"> {remaining === 1 ? 'row' : 'rows'} below</span></Badge>
          )}
        </div>
      )}
    </div>
  );
}
