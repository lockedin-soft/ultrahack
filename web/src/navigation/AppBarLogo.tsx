import type { ReactNode } from 'react';

/** The logo slot. It links to the home screen. */
export function AppBarLogo({ href, label, children }: { href: string; label?: string; children: ReactNode }) {
  return (
    <a href={href} aria-label={label} className="inline-flex text-foreground no-underline">
      {children}
    </a>
  );
}
