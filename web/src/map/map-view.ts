import type { ReactNode } from 'react';
import { fromScreen, toScreen, type Camera, type LonLatBox, type Pt } from './map-camera';

export type MapStatus = 'normal' | 'warning' | 'alarm' | 'info' | 'unknown';
export type MapMarker = {
  id: string;
  position: Pt;
  label: string;
  secondaryLabel?: string;
  status: MapStatus;
  icon?: ReactNode;
  onSelect?: () => void;
};
export type MapShape = {
  id: string;
  coordinates: Pt[];
  status: MapStatus;
  dash?: string;
  /** Stroke width in screen pixels. */
  width?: number;
  /** Drawn faint, as background. */
  muted?: boolean;
  /** Shift in screen pixels to the right of the drawing direction, so that parallel lines sit side by side. */
  offset?: number;
};
export type MapLine = MapShape & { tag?: string };
export type MapLabel = { id: string; position: Pt; text: string; size: 'small' | 'medium' | 'large' };
export type MapSelection = {
  id: string;
  title: string;
  details?: ReactNode;
  actions?: { label: string; onClick: () => void }[];
};
export type MapLegendEntry = { label: string; status: MapStatus; swatch?: 'line' | 'dash' | 'marker'; glyph?: ReactNode; muted?: boolean };
export type MapContent = {
  markers: MapMarker[];
  lines: MapLine[];
  areas: MapShape[];
  labels: MapLabel[];
  selected?: MapSelection | null;
};
export type MapViews = { overview: LonLatBox; detail: LonLatBox };

export const statusColor: Record<MapStatus, string> = {
  normal: 'var(--op-normal)',
  warning: 'var(--op-degraded)',
  alarm: 'var(--op-out)',
  info: 'var(--op-info)',
  unknown: 'var(--op-unknown)',
};
const severity: Record<MapStatus, number> = { normal: 0, info: 1, unknown: 1, warning: 2, alarm: 3 };
const RADIUS = 40;
/* Text waits for zoom and room. Depth is the number of zoom steps in from the widest view. Markers and clusters
   in an alarm or warning state keep their label at every depth; quiet ones get it once the map is zoomed in. */
const PLACE_DEPTH = 1.6;
const LABEL_DEPTH = 2.8;
const CLUSTER_LABEL_DEPTH = 3.4;
const SECONDARY_DEPTH = 3.8;
const LABEL_GAP = 10;
const loud = (status: MapStatus) => status === 'alarm' || status === 'warning';

type Point = { x: number; y: number };
type Side = 'right' | 'left' | 'bottom' | 'top';
type Box = [number, number, number, number];
type ProjectedMarker = MapMarker & Point & { hiddenAt?: Point; labelSide?: Side; showSecondary?: boolean };
export type Cluster = Point & { id: string; items: ProjectedMarker[]; zoomTo?: Camera; labelSide?: Side };

const sides: Side[] = ['right', 'left', 'bottom', 'top'];
function labelBox(side: Side, { x, y }: Point, w: number, h: number): Box {
  switch (side) {
    case 'right': return [x + 18, y - 14, x + 18 + w, y - 14 + h];
    case 'left': return [x - 18 - w, y - 14, x - 18, y - 14 + h];
    case 'bottom': return [x - w / 2, y + 15, x + w / 2, y + 15 + h];
    case 'top': return [x - w / 2, y - 15 - h, x + w / 2, y - 15];
  }
}

export function projectView(content: MapContent, camera: Camera, width: number, height: number, minZoom: number, maxZoom: number, clusterMarkers = true) {
  const depth = camera.zoom - minZoom;
  const { selected } = content;
  const project = (position: Pt): Point => {
    const [x, y] = toScreen(camera, width, height, position);
    return { x, y };
  };
  const onscreen = ({ x, y }: Point) => x >= -20 && x <= width + 20 && y >= -20 && y <= height + 20;
  const markers: ProjectedMarker[] = content.markers.map((marker) => ({ ...marker, ...project(marker.position) }))
    .filter((marker) => marker.id === selected?.id || onscreen(marker));
  const free = markers.filter(({ id }) => id !== selected?.id).sort((a, b) => severity[b.status] - severity[a.status]);
  const clusters: Cluster[] = [];
  for (const lead of clusterMarkers ? free : []) {
    if (lead.hiddenAt) continue;
    const items = free.filter((marker) => !marker.hiddenAt &&
      Math.abs(marker.x - lead.x) < RADIUS && Math.abs(marker.y - lead.y) < RADIUS &&
      Math.hypot(marker.x - lead.x, marker.y - lead.y) < RADIUS);
    if (items.length < 2) continue;
    const x = items.reduce((sum, marker) => sum + marker.x, 0) / items.length;
    const y = items.reduce((sum, marker) => sum + marker.y, 0) / items.length;
    const centre = { x, y };
    for (const marker of items) marker.hiddenAt = centre;
    const canZoom = camera.zoom < maxZoom - 0.03;
    let zoomTo: Camera | undefined;
    if (canZoom) {
      let closest = Infinity;
      for (let i = 0; i < items.length && closest > 1; i++) {
        for (let j = i + 1; j < items.length && closest > 1; j++) {
          closest = Math.min(closest, Math.hypot(items[i].x - items[j].x, items[i].y - items[j].y));
        }
      }
      const zoom = Math.min(maxZoom, camera.zoom + Math.log2(Math.max(1.6, RADIUS * 1.3 / Math.max(closest, 1))));
      const [lng, lat] = fromScreen(camera, width, height, [x, y]);
      zoomTo = { lng, lat, zoom };
    }
    clusters.push({ ...centre, id: items.map(({ id }) => id).sort().join('|'), items, zoomTo });
  }

  const visible = markers.filter((marker) => !marker.hiddenAt);
  const taken: Box[] = [];
  const reserve = ({ x, y }: Point, size: number) => taken.push([x - size, y - size, x + size, y + size]);
  const isFree = ([l, t, r, b]: Box) => l >= 0 && t >= 0 && r <= width && b <= height &&
    !taken.some(([x1, y1, x2, y2]) => x1 < r && x2 > l && y1 < b && y2 > t);
  const placeLabel = (point: Point, w: number, h: number) => sides.find((side) => {
    const [l, t, r, b] = labelBox(side, point, w, h);
    if (!isFree([l, t, r, b])) return false;
    taken.push([l - LABEL_GAP, t - LABEL_GAP, r + LABEL_GAP, b + LABEL_GAP]);
    return true;
  });
  const paths = new Map<string, { status: MapStatus; dash?: string; width: number; muted: boolean; segments: string[] }>();
  function addPath(shape: MapShape, closed: boolean) {
    if (shape.coordinates.length < (closed ? 3 : 2)) return;
    const width = shape.width ?? (closed ? 1.2 : 2.5);
    const dash = shape.dash ?? (closed ? '3 3' : undefined);
    const muted = !!shape.muted;
    const key = `${shape.status}:${dash ?? ''}:${width}:${muted}`;
    const points = offsetLine(shape.coordinates.map(project), shape.offset ?? 0)
      .map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`);
    const segment = `M${points.join('L')}${closed ? 'Z' : ''}`;
    const path = paths.get(key);
    if (path) path.segments.push(segment);
    else paths.set(key, { status: shape.status, dash, width, muted, segments: [segment] });
  }
  content.areas.forEach((area) => addPath(area, true));
  content.lines.forEach((line) => addPath(line, false));
  const tags = content.lines.flatMap(({ id, coordinates, tag }) => {
    if (!tag || coordinates.length < 2) return [];
    const i = Math.floor(coordinates.length / 2);
    const a = coordinates[i - 1], b = coordinates[i];
    const point = project([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    const near = (other: Point, x: number, y: number) =>
      Math.abs(other.x - point.x) < x && Math.abs(other.y - point.y) < y;
    if (!onscreen(point) || visible.some((marker) => near(marker, 26, 18)) ||
      clusters.some((cluster) => near(cluster, 30, 22))) return [];
    return [{ ...point, id, text: tag }];
  });

  visible.forEach((marker) => reserve(marker, 13));
  clusters.forEach((cluster) => reserve(cluster, 17));
  const labelMarker = (marker: ProjectedMarker) => {
    marker.showSecondary = !!marker.secondaryLabel && depth >= SECONDARY_DEPTH;
    marker.labelSide = placeLabel(marker,
      Math.max(marker.label.length, marker.showSecondary ? marker.secondaryLabel!.length : 0) * 6.9 + 4,
      marker.showSecondary ? 28 : 16);
  };
  const labelCluster = (cluster: Cluster) => {
    cluster.labelSide = placeLabel(cluster, clusterLabel(cluster).length * 6.9 + 6, 16);
  };
  visible.filter(({ status }) => loud(status)).forEach(labelMarker);
  clusters.filter(({ items }) => loud(items[0].status)).forEach(labelCluster);
  if (depth >= LABEL_DEPTH) {
    visible.filter(({ status }) => !loud(status)).forEach(labelMarker);
  }
  if (depth >= CLUSTER_LABEL_DEPTH) clusters.filter(({ items }) => !loud(items[0].status)).forEach(labelCluster);
  for (const tag of tags) {
    const box: Box = [tag.x + 10, tag.y - 7, tag.x + 14 + tag.text.length * 5.5, tag.y + 7];
    if (isFree(box)) taken.push(box);
    else tag.text = '';
  }
  const labels = depth < PLACE_DEPTH ? [] : content.labels.flatMap((label) => {
    const { x, y } = project(label.position);
    const box: Box = [x + 5, y - 9, x + 8 + label.text.length * 6.2, y + 5];
    if (!isFree(box)) return [];
    taken.push([box[0] - LABEL_GAP, box[1] - LABEL_GAP, box[2] + LABEL_GAP, box[3] + LABEL_GAP]);
    return [{ ...label, x, y }];
  });
  return { markers, clusters, paths, tags, labels, selected: visible.find(({ id }) => id === selected?.id) };
}

function offsetLine(points: Point[], offset: number): Point[] {
  if (!offset) return points;
  const normal = (a: Point, b: Point) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
  };
  return points.map((point, i) => {
    const before = i > 0 ? normal(points[i - 1], point) : undefined;
    const after = i < points.length - 1 ? normal(point, points[i + 1]) : undefined;
    const n = before && after ? { x: (before.x + after.x) / 2, y: (before.y + after.y) / 2 } : before ?? after!;
    return { x: point.x + n.x * offset, y: point.y + n.y * offset };
  });
}

export function clusterLabel({ items }: Cluster) {
  return `${items[0].label} +${items.length - 1}`;
}
