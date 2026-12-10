import { BellIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tip } from './Tip';

export type NotificationsButtonProps = {
  /** Unread count. The badge is hidden at 0. */
  count: number;
  /** Tooltip and accessible name; the count is added to the name. */
  label: string;
  onClick: () => void;
};

/** A bell icon button with a count badge. */
export function NotificationsButton({ count, label, onClick }: NotificationsButtonProps) {
  return (
    <Tip label={label}>
      <Button variant="outline" size="icon-lg" className="relative" onClick={onClick}
        aria-label={count ? `${label} (${count})` : label}>
        <BellIcon />
        {count > 0 && <Badge aria-hidden="true" variant="notification" size="sm" className="absolute -top-1.5 -right-1.5">{count}</Badge>}
      </Button>
    </Tip>
  );
}
