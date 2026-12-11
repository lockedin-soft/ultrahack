import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';

/** The logo slot. It links to the home screen. */
export function AppBarLogo({ href, label, edition, children }: {
  href: string; label?: string; edition?: string; children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <a href={href} aria-label={label} className="inline-flex text-foreground no-underline">
        {children}
      </a>
      {edition && (
        <Badge variant="outline" shape="square" className="border-primary/40 bg-primary/10 text-ui text-primary">
          {edition}
        </Badge>
      )}
    </div>
  );
}
