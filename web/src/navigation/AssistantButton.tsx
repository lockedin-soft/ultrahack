import type { Ref } from 'react';
import { MessageSquareIcon, SparkleIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tip } from './Tip';

export type AssistantButtonProps = {
  /** Tooltip and accessible name. */
  label: string;
  /** Whether the side panel is open. */
  expanded: boolean;
  /** The id of the side panel. */
  controls: string;
  onToggle: () => void;
  ref?: Ref<HTMLButtonElement>;
};

/** An icon button that opens and closes an assistant side panel. */
export function AssistantButton({ label, expanded, controls, onToggle, ref }: AssistantButtonProps) {
  return (
    <Tip label={label}>
      <Button ref={ref} variant="outline" size="icon-lg" onClick={onToggle}
        aria-label={label} aria-expanded={expanded} aria-controls={controls}>
        <span aria-hidden="true" className="relative flex size-5 items-center justify-center">
          <MessageSquareIcon className="size-4.5" />
          <SparkleIcon className="absolute -top-0.5 -right-0.5 size-2.5 rounded-xs bg-secondary text-primary" />
        </span>
      </Button>
    </Tip>
  );
}
