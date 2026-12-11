import { cn } from '@/lib/utils';
import { LOCATION_STATUS } from './crisis-statuses';
import type { ReportedLocation, SchematicLine, SchematicNode } from './types';

export type GridSchematicProps = {
  nodes: SchematicNode[];
  lines: SchematicLine[];
  /** Names and states of the nodes come from the locations with the same marker. */
  locations: ReportedLocation[];
  label?: string;
  className?: string;
};

type Point = [number, number];

/** A smooth path through the points: each corner becomes a curve to the middle of the next segment. */
function smoothPath(points: Point[]) {
  const [first, ...rest] = points;
  if (!first) return '';
  let d = `M${first[0]} ${first[1]}`;
  rest.forEach((point, index) => {
    const next = rest[index + 1];
    d += next ? ` Q${point[0]} ${point[1]} ${(point[0] + next[0]) / 2} ${(point[1] + next[1]) / 2}` : ` L${point[0]} ${point[1]}`;
  });
  return d;
}

const straightPath = (points: Point[]) => points.map(([x, y], index) => `${index ? 'L' : 'M'}${x} ${y}`).join(' ');

/**
 * A schematic of the affected part of the grid: district boundaries, feeders and a numbered marker per substation.
 * Numbers and colours match the reported locations. Not to scale.
 */
export function GridSchematic({ nodes, lines, locations, label = 'Grid schematic', className }: GridSchematicProps) {
  const byMarker = new Map(locations.filter((l) => l.marker !== undefined).map((l) => [l.marker, l]));
  return (
    <figure aria-label={label} className={cn('relative h-full min-h-[--spacing(64)] overflow-hidden rounded-sm border bg-muted/60', className)}>
      {/* ds-allow: schematic lines in a 100 × 100 box; stroke colours are tokens and widths do not scale. */}
      <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full">
        {lines.map((line, index) => (
          <path key={index} d={line.kind === 'boundary' ? smoothPath(line.points) : straightPath(line.points)} fill="none" vectorEffect="non-scaling-stroke"
            stroke={line.kind === 'boundary' ? 'var(--accent-strong)' : 'var(--text-faint)'} strokeWidth={line.kind === 'boundary' ? 3 : 1.5} />
        ))}
      </svg>
      <ul>
        {nodes.map((node) => {
          const location = byMarker.get(node.marker);
          const status = location && LOCATION_STATUS[location.status];
          return (
            <li key={node.marker} className="absolute -translate-1/2" style={{ left: `${node.x}%`, top: `${node.y}%` }}>
              <span className={cn('t grid size-8 place-items-center rounded-full border-2 bg-background text-sm font-normal wall:size-10 wall:text-lg',
                status ? cn(status.edge, status.tone) : 'border-line-strong')}>
                {node.marker}
              </span>
              {location && (
                <span className={cn('absolute left-1/2 -translate-x-1/2 rounded-xs bg-muted/80 px-1 text-sm whitespace-nowrap wall:text-title',
                  node.labelAt === 'above' ? 'bottom-full mb-2' : 'top-full mt-1')}>
                  {location.name}
                  {status && <span className="sr-only">: {status.label}</span>}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </figure>
  );
}
