import { useId, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Pressable } from '@/components/ui/pressable';
import { cn } from '@/lib/utils';
import { ChevronDown } from 'lucide-react';
import './expandable-row.css';

export function ExpandableRow({ title, meta, status, attention, summary, open, onToggle, children }: {
  title: string;
  meta: string;
  status?: string;
  attention?: boolean;
  summary: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const detailsId = useId();
  return (
    <li className={cn('expandable-row', open && 'is-open')}>
      <Pressable className="expandable-row-toggle" aria-expanded={open} aria-controls={detailsId} onClick={onToggle}>
        <span className="expandable-row-body">
          <span className="expandable-row-text">
            <span className="expandable-row-top">
              <span className="expandable-row-title">{title}</span>
              {status && (attention
                ? <Badge variant="conflict" shape="square" size="sm">{status}</Badge>
                : <span className="expandable-row-status">{status}</span>)}
              <span className="expandable-row-chevron"><ChevronDown size={14} strokeWidth={1.6} aria-hidden="true" /></span>
            </span>
            <span className="expandable-row-meta">{meta}</span>
            <span className="expandable-row-summary">{summary}</span>
          </span>
        </span>
      </Pressable>
      <div id={detailsId} className="expandable-row-details" hidden={!open}>
        {open && children}
      </div>
    </li>
  );
}
