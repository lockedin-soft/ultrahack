import type { ReactNode } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * DS tooltip on an interactive element, in place of a native title.
 * The trigger sets its own data-slot, so a Button child passes its data-slot again to keep its DS styles.
 */
export function Tip({ label, description, side, children }: { label: string; description?: string; side?: 'top' | 'right' | 'bottom' | 'left'; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>{label}{description && <span className="block">{description}</span>}</TooltipContent>
    </Tooltip>
  );
}
