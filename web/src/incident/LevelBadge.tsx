import { Badge } from '@/components/ui/badge';

/** Crisis level L1 to L3: md in lists, lg in headers. L3 is a solid alarm. */
export function LevelBadge({ level, size = 'md' }: { level: 1 | 2 | 3; size?: 'md' | 'lg' }) {
  const variant = level === 3 ? 'alert' : level === 2 ? 'degraded' : 'outline';
  return <Badge variant={variant} shape="square" size={size} weight="strong" aria-label={`Level ${level}`}>L{level}</Badge>;
}
