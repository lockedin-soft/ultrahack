import { useLayoutEffect, useRef, useState } from 'react';
import { Pressable } from '@/components/ui/pressable';
import { cn } from '@/lib/utils';
import { nodeStateAt, stateTone, type SiteGroup, type SiteNode, type SiteSchema, type StateKey } from './model';

type Box = { left: number; right: number; top: number; bottom: number; group: number };
type Path = { d: string; dashed: boolean; colour: string };

/** States in which power does not flow through a part: its links are drawn dashed. */
const DEAD: readonly StateKey[] = ['out', 'underControl'];
/** Below this width the groups stack and the connectors are left off. */
const ROW_MIN_WIDTH = 640;

const fill = (state: StateKey) =>
  state === 'out' || state === 'atRisk' ? `color-mix(in srgb, ${stateTone[state].colour} 9%, var(--card))` : 'var(--card)';
const border = (state: StateKey) => (state === 'restored' ? 'var(--op-normal)' : stateTone[state].colour);

/**
 * The affected site as a schematic, in the style of a plant overview: groups from left to right in the direction of the power flow,
 * right-angled links between parts, leaders for lines that leave the site, and a row of utilities and safety underneath.
 * Every part shows its state at `now`.
 */
export function SiteDiagram({ site, now, selected, onSelect, compact = false }: {
  site: SiteSchema;
  now: number;
  selected?: string;
  onSelect?: (id: string | undefined) => void;
  compact?: boolean;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const nodes = useRef(new Map<string, HTMLElement>());
  const exits = useRef(new Map<string, HTMLElement>());
  const [paths, setPaths] = useState<Path[]>([]);
  const [wide, setWide] = useState(true);
  const all = [...site.groups.flatMap(({ nodes: n }) => n), ...(site.utilities?.nodes ?? [])];
  const stateOf = (id: string) => {
    const node = all.find((n) => n.id === id);
    return node ? nodeStateAt(node, now)?.state ?? 'unknown' : 'unknown';
  };
  const stateKey = all.map((node) => nodeStateAt(node, now)?.state ?? 'unknown').join();

  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => {
      const origin = element.getBoundingClientRect();
      setWide(origin.width >= ROW_MIN_WIDTH);
      if (origin.width < ROW_MIN_WIDTH) { setPaths([]); return; }
      const boxes = new Map<string, Box>();
      site.groups.forEach((group, index) => group.nodes.forEach(({ id }) => {
        const rect = nodes.current.get(id)?.getBoundingClientRect();
        if (rect) boxes.set(id, { left: rect.left - origin.left, right: rect.right - origin.left, top: rect.top - origin.top, bottom: rect.bottom - origin.top, group: index });
      }));
      const next: Path[] = [];
      for (const [from, to] of site.links) {
        const a = boxes.get(from);
        const b = boxes.get(to);
        if (!a || !b) continue;
        const dashed = DEAD.includes(stateOf(from)) || DEAD.includes(stateOf(to));
        if (a.group === b.group) {
          const x = (Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2;
          const [top, bottom] = a.top < b.top ? [a, b] : [b, a];
          next.push({ d: `M ${x} ${top.bottom} V ${bottom.top}`, dashed, colour: 'var(--line-strong)' });
          continue;
        }
        const [l, r] = a.group < b.group ? [a, b] : [b, a];
        const y1 = (l.top + l.bottom) / 2;
        const y2 = (r.top + r.bottom) / 2;
        const mid = Math.round((l.right + r.left) / 2);
        next.push({ d: `M ${l.right} ${y1} H ${mid} V ${y2} H ${r.left}`, dashed, colour: 'var(--line-strong)' });
      }
      for (const [id, label] of exits.current) {
        const box = boxes.get(id);
        const rect = label.getBoundingClientRect();
        if (!box) continue;
        const state = stateOf(id);
        const x = (box.left + box.right) / 2;
        next.push({ d: `M ${x} ${box.bottom} V ${rect.top - origin.top - 2}`, dashed: DEAD.includes(state), colour: state === 'normal' || state === 'restored' ? 'var(--op-normal)' : 'var(--line-strong)' });
      }
      setPaths(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [site, stateKey]); // eslint-disable-line react-hooks/exhaustive-deps -- stateOf reads the same inputs

  const register = (map: Map<string, HTMLElement>, id: string) => (element: HTMLElement | null) => {
    if (element) map.set(id, element); else map.delete(id);
  };

  const renderNode = (node: SiteNode) => {
    const { state, status, detail } = nodeStateAt(node, now) ?? { state: 'unknown', status: 'Not recorded', detail: undefined };
    const tone = stateTone[state];
    const active = node.id === selected;
    const showCode = node.code && !node.label.endsWith(`.${node.code}`);
    return (
      <div key={node.id} className="grid justify-items-stretch">
        <Pressable ref={register(nodes.current, node.id)} aria-pressed={active} disabled={!onSelect}
          aria-label={`${node.label}: ${status}${detail ? `. ${detail}` : ''}`}
          onClick={() => onSelect?.(active ? undefined : node.id)}
          className={cn('grid min-w-0 gap-1 rounded-xs border-2 text-left disabled:cursor-default disabled:opacity-100',
            compact ? 'px-2.5 py-2' : 'px-3.5 py-3', active && 'ring-2 ring-primary ring-offset-2 ring-offset-background')}
          style={{ borderColor: border(state), background: fill(state), borderStyle: tone.dashed ? 'dashed' : undefined }}>
          <span className="flex items-start justify-between gap-2">
            <span className="min-w-0 text-sm font-semibold text-foreground">{node.label}</span>
            {showCode && <span className="t shrink-0 text-ui" style={{ color: state === 'unknown' ? 'var(--text-secondary)' : border(state) }}>{node.code}</span>}
          </span>
          <span className={cn('text-ui', state === 'normal' || state === 'unknown' || state === 'restored' ? 'text-muted-foreground' : tone.text)}>{status}</span>
        </Pressable>
        {node.exit && (
          <span ref={register(exits.current, node.id)}
            className={cn('mt-6 justify-self-center text-center text-ui', state === 'normal' || state === 'restored' ? 'text-op-normal-foreground' : 'text-muted-foreground')}>
            {node.exit}
          </span>
        )}
      </div>
    );
  };

  const renderGroup = (group: SiteGroup) => (
    <section key={group.id} aria-label={group.label} className="grid min-w-0 content-start gap-3">
      <h3 className="truncate text-ui text-text-secondary">{group.label}</h3>
      {group.nodes.map(renderNode)}
    </section>
  );

  const selectedNode = all.find(({ id }) => id === selected);
  const selectedState = selectedNode && nodeStateAt(selectedNode, now);

  return (
    <div className="grid gap-4">
      {!compact && site.subtitle && <p className="text-ui text-text-secondary">{site.subtitle}</p>}
      <div ref={frame} className="relative">
        {/* ds-allow: schematic connectors are drawn between measured boxes; colours come from tokens. */}
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible">
          {paths.map((path, index) => (
            <path key={index} d={path.d} fill="none" stroke={path.colour} strokeWidth={1.5} strokeDasharray={path.dashed ? '4 4' : undefined} />
          ))}
        </svg>
        <div className={cn('relative grid gap-y-6', wide && (compact ? 'gap-x-6' : 'gap-x-14'))}
          style={{ gridTemplateColumns: wide ? `repeat(${site.groups.length}, minmax(0, 1fr))` : 'minmax(0, 1fr)' }}>
          {site.groups.map(renderGroup)}
        </div>
        {site.utilities && (
          <section aria-label={site.utilities.label} className="relative mt-8 grid gap-3">
            <h3 className="text-ui text-text-secondary">{site.utilities.label}</h3>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(--spacing(44),1fr))] gap-3">
              {site.utilities.nodes.map(renderNode)}
            </div>
          </section>
        )}
      </div>
      {!compact && (
        <p role="status" className="min-h-10 border-t pt-3 text-ui text-muted-foreground">
          {selectedNode
            ? <><strong className="font-semibold text-foreground">{selectedNode.label}</strong> · <span className={stateTone[selectedState?.state ?? 'unknown'].text}>{selectedState?.status ?? 'Not recorded'}</span>{selectedState?.detail && <> · {selectedState.detail}</>}</>
            : 'Select a part to see its state. The schematic follows the crisis clock.'}
        </p>
      )}
    </div>
  );
}
