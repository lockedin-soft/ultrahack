import { Badge } from '@/components/ui/badge';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';

export type RecordEntry = {
  id: string;
  title: string;
  detail: string;
  status?: string;
  variant?: 'outline' | 'conflict' | 'out' | 'normal' | 'degraded' | 'unknown';
  evidence?: readonly string[];
};

export function RecordList({ entries, emptyLabel }: { entries: readonly RecordEntry[]; emptyLabel: string }) {
  if (!entries.length) return <p className="p-4 text-muted-foreground">{emptyLabel}</p>;

  return (
    <Accordion type="multiple" className="divide-y divide-border">
      {entries.map(({ id, title, detail, status, variant, evidence }) => (
        <AccordionItem key={id} value={id} className="px-4">
          <AccordionTrigger className="items-center gap-3 text-left">
            <span className="flex flex-1 flex-wrap items-center justify-between gap-2">
              <span>{title}</span>
              {status && <Badge variant={variant ?? 'outline'} shape="square">{status}</Badge>}
            </span>
          </AccordionTrigger>
          <AccordionContent className="text-muted-foreground">
            <p>{detail}</p>
            {evidence && (
              <ul className="mt-3 list-disc space-y-1 pl-4">
                {evidence.map((line) => <li key={line}>{line}</li>)}
              </ul>
            )}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
