import { ArrowDown, ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Pressable } from '@/components/ui/pressable';

export type DiagramStage = {
  id: string;
  label: string;
  nodes: readonly {
    id: string;
    label: string;
    status: string;
    detail: string;
    tone: 'normal' | 'out' | 'unknown';
  }[];
};

export function SiteDiagram({ title, stages, selected, onSelect }: {
  title: string;
  stages: readonly DiagramStage[];
  selected: string | undefined;
  onSelect: (id: string) => void;
}) {
  const active = stages.flatMap(({ nodes }) => nodes).find(({ id }) => id === selected);

  return (
    <section aria-label={title} className="rounded-lg border bg-background p-4 narrow:p-6">
      <h2 className="mb-6 font-medium">{title}</h2>
      <ol className="flex flex-col gap-3 narrow:flex-row">
        {stages.map(({ id, label, nodes }, index) => (
          <li key={id} className="flex min-w-0 flex-1 flex-col items-center gap-3 narrow:flex-row">
            {index > 0 && <>
              <ArrowDown aria-hidden="true" className="size-4 text-muted-foreground narrow:hidden" />
              <ArrowRight aria-hidden="true" className="hidden size-4 shrink-0 text-muted-foreground narrow:block" />
            </>}
            <section className="w-full self-start">
              <h3 className="mb-2 text-xs text-muted-foreground">{label}</h3>
              <ul className="grid gap-2">
                {nodes.map((node) => (
                  <li key={node.id}>
                    <Pressable aria-pressed={node.id === selected} onClick={() => onSelect(node.id)}
                      className="grid w-full gap-2 rounded-xs border bg-card p-3 text-left hover:border-primary aria-pressed:border-primary"
                      style={{ borderColor: node.id === selected ? 'var(--primary)' : `var(--op-${node.tone})` }}>
                      <span className="font-medium">{node.label}</span>
                      <Badge variant={node.tone} shape="square">{node.status}</Badge>
                    </Pressable>
                  </li>
                ))}
              </ul>
            </section>
          </li>
        ))}
      </ol>
      {active && <p role="status" className="mt-5 border-t pt-4 text-muted-foreground">
        <strong className="text-foreground">{active.label}</strong>{' · '}{active.detail}
      </p>}
    </section>
  );
}
