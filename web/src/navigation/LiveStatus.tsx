import { RadioIcon, RadioOffIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

export type LiveStatusProps = {
  /** Whether the app shows live data. */
  live: boolean;
  liveLabel: string;
  offLabel: string;
};

/**
 * A short live status under the app bar. Live is the normal state, so it stays quiet: only the icon has colour.
 * Not live gets a muted icon.
 */
export function LiveStatus({ live, liveLabel, offLabel }: LiveStatusProps) {
  return (
    <Badge variant="outline" className="bg-card">
      {live
        ? <RadioIcon aria-hidden="true" className="text-primary" />
        : <RadioOffIcon aria-hidden="true" className="text-muted-foreground" />}
      {live ? liveLabel : offLabel}
    </Badge>
  );
}
