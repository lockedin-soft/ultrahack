import type { Ref } from 'react';
import { TvMinimal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tip } from './Tip';

export type WallViewButtonProps = {
  /** Tooltip and accessible name. */
  label: string;
  onOpen: () => void;
  ref?: Ref<HTMLButtonElement>;
};

/** An icon button that opens the wall view: the crisis overview in full screen, for the control-room video wall. */
export function WallViewButton({ label, onOpen, ref }: WallViewButtonProps) {
  return (
    <Tip label={label}>
      <Button ref={ref} variant="outline" size="icon-lg" onClick={onOpen} aria-label={label} aria-haspopup="dialog">
        <TvMinimal />
      </Button>
    </Tip>
  );
}
