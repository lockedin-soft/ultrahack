import { InfoIcon, MinusIcon, PlusIcon, XIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { LngLat, Map as GlMap } from 'maplibre-gl';
import { Button } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { space } from '@/lib/layout';
import { cn } from '@/lib/utils';
import { cssDuration } from './css';
import { fitCamera, pxPerKm, type Camera, type LonLatBox } from './map-camera';
import { BASEMAP_SOURCE, basemapStyle, hasExtract, registerPmtiles } from './map-style';
import { clusterLabel, projectView, statusColor, type Cluster, type MapContent, type MapLegendEntry, type MapViews } from './map-view';
import 'maplibre-gl/dist/maplibre-gl.css';
import './map.css';

export type InteractiveMapProps = MapContent & {
  bounds: LonLatBox;
  views: MapViews;
  tilesUrl?: string;
  fallbackBasemap?: { url: string; attribution: { name: string; href: string } };
  legend?: MapLegendEntry[];
  onClose?: () => void;
  readOnly?: boolean;
  tools?: ReactNode;
  children?: ReactNode;
};

const LINE = { fill: 'none', strokeLinejoin: 'round', vectorEffect: 'non-scaling-stroke' } as const;
const CARD_SIDE_OFFSET = space(4.5);
const CARD_ALIGN_OFFSET = -space(5);
const LIST_SIDE_OFFSET = space(1.5);
const LIST_ALIGN_OFFSET = space(2.5);
const COLLISION_PADDING = space(2);
const CLUSTER_LIST_ROOM = space(70);
const CARD_ROOM = space(73);
const KEY_PAN = space(20);

function moveMs(token: string, fallback: number) {
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : cssDuration(token, fallback);
}

function cameraLimits(views: MapViews, width: number, height: number, readOnly: boolean) {
  const inset = { top: readOnly ? 0.04 * height : Math.min(space(16) + 0.03 * height, height / 3), bottom: 0.07 * height,
    left: 0.04 * width, right: 0.04 * width };
  const overview = fitCamera(views.overview, width, height, inset);
  const detail = fitCamera(views.detail, width, height, inset);
  const minZoom = Math.max(overview.zoom - 0.32, 0);
  return { overview, minZoom, maxZoom: Math.max(minZoom + 1, Math.min(20, detail.zoom + 1.58)) };
}

type Frame = { camera: Camera; width: number; height: number; minZoom: number; maxZoom: number };

export function InteractiveMap({ bounds, views, tilesUrl, fallbackBasemap, legend, onClose, tools, children, readOnly = false, ...content }: InteractiveMapProps) {
  const node = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const map = useRef<GlMap | null>(null);
  const dragged = useRef(false);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [detailedBasemap, setDetailedBasemap] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [frame, setFrame] = useState<Frame | null>(null);

  useEffect(() => {
    const container = node.current;
    if (!container) return;
    const abort = new AbortController();
    setDetailedBasemap(false);
    const [west, east, south, north] = bounds;
    const measure = () => ({ width: Math.max(1, container.clientWidth), height: Math.max(1, container.clientHeight) });
    let { width, height } = measure();
    let limits = cameraLimits(views, width, height, readOnly);
    const { overview, minZoom, maxZoom } = limits;
    setUnavailable(false);
    let gl: GlMap;
    try {
      gl = new GlMap({
        container, style: basemapStyle(undefined, fallbackBasemap?.url), center: [overview.lng, overview.lat], zoom: Math.max(overview.zoom, minZoom),
        minZoom, maxZoom, maxBounds: [[west, south], [east, north]],
        // At overview the viewport can be wider or taller than the extract. Keep its centre within the bounds
        // while allowing the full configured view to fit at either aspect ratio.
        transformConstrain: ({ lng, lat }, zoom) => ({
          center: new LngLat(Math.min(east, Math.max(west, lng)), Math.min(north, Math.max(south, lat))),
          zoom: Math.min(limits.maxZoom, Math.max(limits.minZoom, zoom)),
        }),
        interactive: !readOnly, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, keyboard: false,
        renderWorldCopies: false, fadeDuration: 0, trackResize: false,
      });
    } catch (error) {
      console.warn('Map renderer unavailable.', error);
      setUnavailable(true);
      return;
    }
    map.current = gl;
    gl.touchZoomRotate.disableRotation();
    gl.getCanvas().setAttribute('tabindex', '-1');
    const box = document.createElement('div');
    box.className = 'map-layer-box';
    gl.getCanvasContainer().appendChild(box);
    setLayer(box);

    let resizing = false;
    let moved = false;
    let dragEndTimer: number | undefined;
    const readFrame = (): Frame => {
      const { lng, lat } = gl.getCenter();
      return { camera: { lng, lat, zoom: gl.getZoom() }, width, height,
        minZoom: limits.minZoom, maxZoom: limits.maxZoom };
    };
    setFrame(readFrame());
    gl.on('move', () => {
      if (resizing) return;
      moved = true;
      // Update the overlays in the same frame as the basemap.
      flushSync(() => setFrame(readFrame()));
    });
    gl.on('dragstart', () => { dragged.current = true; });
    gl.on('dragend', () => { dragEndTimer = window.setTimeout(() => { dragged.current = false; }, 0); });

    const observer = new ResizeObserver(() => {
      const size = measure();
      if (size.width === width && size.height === height) return;
      ({ width, height } = size);
      limits = cameraLimits(views, width, height, readOnly);
      resizing = true;
      try {
        gl.resize();
        gl.setMaxZoom(Math.max(gl.getMinZoom(), limits.maxZoom));
        gl.setMinZoom(limits.minZoom);
        gl.setMaxZoom(limits.maxZoom);
        if (!moved) gl.jumpTo({ center: [limits.overview.lng, limits.overview.lat], zoom: limits.overview.zoom });
      } finally {
        resizing = false;
      }
      setFrame(readFrame());
    });
    observer.observe(container);

    if (tilesUrl) {
      const url = new URL(tilesUrl, document.baseURI).href;
      void hasExtract(url, abort.signal).then((available) => {
        if (abort.signal.aborted) return;
        if (!available) {
          console.warn('Detailed basemap unavailable. Showing the fallback map.');
          return;
        }
        let failed = false;
        gl.on('error', (event) => {
          if (failed || abort.signal.aborted || !('sourceId' in event) || event.sourceId !== BASEMAP_SOURCE) return;
          failed = true;
          console.warn('Detailed basemap failed to load. Showing the fallback map.', event.error);
          queueMicrotask(() => {
            if (abort.signal.aborted) return;
            gl.setStyle(basemapStyle(undefined, fallbackBasemap?.url));
            setDetailedBasemap(false);
          });
        });
        registerPmtiles();
        gl.setStyle(basemapStyle(url));
        setDetailedBasemap(true);
      });
    }
    return () => {
      abort.abort();
      observer.disconnect();
      window.clearTimeout(dragEndTimer);
      dragged.current = false;
      map.current = null;
      gl.remove();
    };
  }, [bounds, views, tilesUrl, fallbackBasemap, readOnly]);

  function zoomBy(step: number, token = '--duration-slow', fallback = 220) {
    const gl = map.current;
    gl?.zoomTo(gl.getZoom() + step, { duration: moveMs(token, fallback) });
  }

  function flyTo({ lng, lat, zoom }: Camera) {
    const duration = moveMs('--duration-slowest', 420);
    const target = { center: [lng, lat] as [number, number], zoom };
    if (duration) map.current?.flyTo({ ...target, duration, essential: true });
    else map.current?.jumpTo(target);
  }

  function keys(event: KeyboardEvent) {
    if (event.target !== event.currentTarget || event.metaKey || event.ctrlKey || event.altKey || !map.current) return;
    const pan = (x: number, y: number) => () => map.current?.panBy([x, y], { duration: moveMs('--duration-base', 150) });
    const zoom = (step: number) => () => zoomBy(step, '--duration-base', 150);
    const actions: Record<string, () => void> = {
      '+': zoom(1), '=': zoom(1), '-': zoom(-1), _: zoom(-1),
      ArrowLeft: pan(-KEY_PAN, 0), ArrowRight: pan(KEY_PAN, 0), ArrowUp: pan(0, -KEY_PAN), ArrowDown: pan(0, KEY_PAN),
    };
    if (!Object.hasOwn(actions, event.key)) return;
    event.preventDefault();
    actions[event.key]();
  }

  const view = frame && projectView(content, frame.camera, frame.width, frame.height, frame.minZoom, frame.maxZoom, !readOnly);
  const pixelsPerKm = frame ? pxPerKm(frame.camera) : 0;
  const scaleKm = [100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1].find((km) => km * pixelsPerKm <= space(30));
  const scalePx = (scaleKm ?? 0) * pixelsPerKm;
  const attributions = fallbackBasemap && !detailedBasemap ? [fallbackBasemap.attribution] : [
    { name: '© OpenStreetMap contributors', href: 'https://www.openstreetmap.org/copyright' },
    { name: 'Protomaps', href: 'https://protomaps.com' },
  ];

  return (
    <section className="interactive-map" data-read-only={readOnly || undefined} aria-label="Map">
      <div ref={surface} className="map-surface" tabIndex={readOnly ? undefined : 0} role="group" aria-roledescription="map"
        aria-label={readOnly ? "Belgian high-voltage grid overview" : "Map. Drag or use the arrow keys to move. Scroll, pinch or press plus and minus to zoom."}
        onClickCapture={(event) => {
          if (dragged.current) { event.stopPropagation(); event.preventDefault(); }
        }} onKeyDown={readOnly ? undefined : keys}>
        <div ref={node} className="map-gl" />
        {layer && view && createPortal(
          <MapOverlay view={view} selected={readOnly ? undefined : content.selected} onClose={onClose} onZoom={flyTo} readOnly={readOnly}
            focusMap={() => surface.current?.focus()} width={frame.width} height={frame.height} />, layer)}
      </div>
      {unavailable && <p role="status" className="absolute inset-0 grid place-items-center text-sm text-text-secondary">Map requires WebGL.</p>}
      {!readOnly && !unavailable && <div className="map-tools">
        {tools}
        <div role="group" aria-label="Zoom" className="flex flex-col shadow-float">
          {/* ds-allow: the zoom pair is joined, so the inner corners are square. */}
          <MapTip label="Zoom in"><Button data-slot="button" variant="outline" size="icon-lg" className="rounded-b-none"
            onClick={() => zoomBy(1)} disabled={!frame || frame.camera.zoom >= frame.maxZoom - 0.01} aria-label="Zoom in"><PlusIcon /></Button></MapTip>
          {/* ds-allow: the zoom pair is joined, so the inner corners are square. */}
          <MapTip label="Zoom out"><Button data-slot="button" variant="outline" size="icon-lg" className="rounded-t-none border-t-0"
            onClick={() => zoomBy(-1)} disabled={!frame || frame.camera.zoom <= frame.minZoom + 0.01} aria-label="Zoom out"><MinusIcon /></Button></MapTip>
        </div>
        {legend && <MapKey legend={legend} />}
      </div>}
      {!unavailable && <div className="map-footer">
        <span className="flex items-center gap-1 whitespace-nowrap" aria-label="Map attribution">
          {attributions.map(({ name, href }, index) => (
            <span key={href}>
              {index > 0 && <span aria-hidden="true">· </span>}
              {readOnly ? name : <a href={href} target="_blank" rel="noopener">{name}</a>}
            </span>
          ))}
        </span>
        {scalePx > 0 && <span className="flex items-center gap-1 whitespace-nowrap tabular-nums">
          {scaleKm} km
          <span aria-hidden="true" className="h-1 border border-current border-t-0" style={{ width: scalePx }} />
        </span>}
      </div>}
      {!readOnly && children && <div className="map-bottom">{children}</div>}
    </section>
  );
}

type PopoverSide = 'left' | 'right' | 'top' | 'bottom';

function popupSide(x: number, y: number, width: number, height: number, room: number): PopoverSide {
  if (Math.max(x, width - x) < room) return y < height / 2 ? 'bottom' : 'top';
  return x > width / 2 ? 'left' : 'right';
}

function MapOverlay({ view, selected, onClose, onZoom, focusMap, width, height, readOnly }: {
  view: ReturnType<typeof projectView>;
  selected: MapContent['selected'];
  onClose?: () => void;
  readOnly: boolean;
  onZoom: (camera: Camera) => void;
  focusMap: () => void;
  width: number;
  height: number;
}) {
  const anchor = view.selected;
  const side = anchor && popupSide(anchor.x, anchor.y, width, height, CARD_ROOM);
  const vertical = side === 'top' || side === 'bottom';
  return (
    <div className="map-layer">
      {/* ds-allow: geographic paths use projected coordinates rather than icon assets. */}
      <svg aria-hidden="true" className="map-shapes">
        {Array.from(view.paths, ([key, { segments, status, width, dash, muted }]) => (
          <path key={key} d={segments.join('')} {...LINE} className={muted ? 'map-shape-muted' : undefined}
            stroke={statusColor[status]} strokeWidth={width} strokeDasharray={dash} />
        ))}
      </svg>
      {view.labels.map(({ id, x, y, text, size }) => <span key={id} aria-hidden="true" className="map-place"
        data-size={size} style={{ left: x, top: y }}><span />{text}</span>)}
      {view.tags.filter(({ text }) => text).map(({ id, x, y, text }) =>
        <span key={id} className="map-line-tag" style={{ left: x, top: y }}>{text}</span>)}
      {view.markers.map((marker) => {
        const { id, x, y, hiddenAt, labelSide, label, secondaryLabel, showSecondary, onSelect, icon, status } = marker;
        const isSelected = id === selected?.id;
        const tile = <span className="map-marker-tile" data-status={status} style={{ '--marker-color': statusColor[status] } as CSSProperties}>{icon}</span>;
        return (
          <div key={id} className={cn('mapmk', hiddenAt && 'mapmk-in')} inert={!!hiddenAt} aria-hidden={!!hiddenAt || undefined}
            style={{ left: x, top: y, zIndex: isSelected ? 'var(--z-map-marker-active)' : 'var(--z-map-area)',
              transform: hiddenAt ? `translate(${hiddenAt.x - x}px, ${hiddenAt.y - y}px) scale(.4)` : undefined }}>
            {readOnly || !onSelect ? <span className="pin map-marker-pin" aria-hidden="true">{tile}</span> : (
              <Pressable className="pin map-marker-pin" onClick={onSelect} aria-label={[label, secondaryLabel].filter(Boolean).join(', ')}
                aria-expanded={isSelected}>{tile}</Pressable>
            )}
            {labelSide && <span className="map-marker-label" data-side={labelSide} aria-hidden="true">
              {label}{showSecondary && <span>{secondaryLabel}</span>}
            </span>}
          </div>
        );
      })}
      {view.clusters.map((cluster) => <ClusterPin key={cluster.id} cluster={cluster} onZoom={onZoom} />)}
      {selected && anchor && (
        <Popover open onOpenChange={(open) => { if (!open) onClose?.(); }}>
          <PopoverAnchor className="map-anchor" style={{ left: anchor.x, top: anchor.y }} />
          <PopoverContent variant="card" aria-label={selected.title} side={side} align={vertical ? 'center' : 'start'}
            sideOffset={CARD_SIDE_OFFSET} alignOffset={vertical ? 0 : CARD_ALIGN_OFFSET} sticky="always"
            className="max-h-(--radix-popover-content-available-height) max-w-[calc(100vw-(--spacing(4)))] overflow-y-auto"
            updatePositionStrategy="always" collisionPadding={COLLISION_PADDING}
            onInteractOutside={(event) => { if (event.target instanceof Element && event.target.closest('.map-surface')) event.preventDefault(); }}
            onFocusOutside={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => { event.preventDefault(); focusMap(); }}>
            <div className="flex items-start justify-between gap-2">
              <span className="text-sm leading-snug font-semibold">{selected.title}</span>
              <Button variant="ghost" size="icon-xs" onClick={onClose} aria-label="Close details"><XIcon /></Button>
            </div>
            {selected.details && <div className="text-ui leading-normal text-text-secondary">{selected.details}</div>}
            {selected.actions?.map(({ label, onClick }) =>
              <Button key={label} variant="outline" size="sm" onClick={onClick} className="mt-0.5 self-start">{label}</Button>)}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}

function ClusterPin({ cluster, onZoom }: { cluster: Cluster; onZoom: (camera: Camera) => void }) {
  const { items, zoomTo, labelSide } = cluster;
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ side: PopoverSide; align: 'start' | 'end' | 'center'; area: Element | null }>(
    { side: 'right', align: 'start', area: null });
  const pin = useRef<HTMLButtonElement>(null);
  function openList(next: boolean) {
    const area = pin.current?.closest('.map-surface') ?? null;
    const bounds = pin.current?.getBoundingClientRect();
    const surface = area?.getBoundingClientRect();
    if (next && bounds && surface) {
      const x = bounds.left + bounds.width / 2 - surface.left;
      const y = bounds.top + bounds.height / 2 - surface.top;
      const side = popupSide(x, y, surface.width, surface.height, CLUSTER_LIST_ROOM);
      const vertical = side === 'top' || side === 'bottom';
      setPlace({ side, align: vertical ? 'center' : y < surface.height / 2 ? 'start' : 'end', area });
    }
    setOpen(next);
  }
  const status = items[0].status;
  const color = status === 'unknown' ? 'var(--text-tertiary)' : statusColor[status];
  const count = `${items.length} items here`;
  const trigger = <Pressable ref={pin} className={cn('pin cl-pin', status === 'alarm' && 'ring-3 ring-op-out/28',
    status === 'warning' && 'ring-3 ring-op-degraded/25')} style={{ borderColor: color }}
    onClick={zoomTo ? () => onZoom(zoomTo) : undefined}
    aria-label={`${count}. ${zoomTo ? 'Zoom in to see them' : 'Open the list'}`}>{items.length}</Pressable>;
  return (
    <div className="cl" style={{ left: cluster.x, top: cluster.y }}>
      {zoomTo ? trigger : (
        <Popover open={open} onOpenChange={openList}>
          <PopoverTrigger asChild>{trigger}</PopoverTrigger>
          <PopoverContent variant="list" aria-label={count} side={place.side} align={place.align} sideOffset={LIST_SIDE_OFFSET}
            alignOffset={place.align === 'center' ? 0 : LIST_ALIGN_OFFSET} sticky="always"
            className="max-w-[calc(100vw-(--spacing(4)))]" collisionBoundary={place.area} collisionPadding={COLLISION_PADDING}>
            <div className="flex items-center justify-between pt-0.5 pr-1.5 pb-1.5 pl-3 text-xs font-semibold text-muted-foreground">
              <span>{count}</span>
              <Button variant="ghost" size="icon-xs" onClick={() => setOpen(false)} aria-label="Close list"><XIcon /></Button>
            </div>
            {items.map(({ id, label, status: itemStatus, onSelect }) =>
              <Button key={id} variant="ghost" className="w-full justify-start gap-2 px-3 text-ui text-foreground"
                onClick={() => { setOpen(false); onSelect?.(); }}>
                <span className="size-1.75 flex-none rounded-full" style={{ backgroundColor: statusColor[itemStatus] }} />{label}
              </Button>)}
          </PopoverContent>
        </Popover>
      )}
      {labelSide && !open && <span className="cl-l1" data-side={labelSide} aria-hidden="true">{clusterLabel(cluster)}</span>}
    </div>
  );
}

function MapKey({ legend }: { legend: MapLegendEntry[] }) {
  const [open, setOpen] = useState(false);
  const heading = useId();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <MapTip label="Legend">
        <PopoverTrigger asChild>
          <Button data-slot="button" variant="outline" size="icon-lg" className="flex-none shadow-float"
            aria-label={open ? 'Hide legend' : 'Show legend'}><InfoIcon aria-hidden="true" /></Button>
        </PopoverTrigger>
      </MapTip>
      <PopoverContent aria-labelledby={heading} side="left" align="end" sideOffset={space(2)}
        onOpenAutoFocus={(event) => event.preventDefault()} onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
        className="w-auto max-w-[calc(100vw-(--spacing(10)))] gap-3 px-3.5 py-3">
        <h2 id={heading} className="m-0 text-sm font-semibold text-foreground">Legend</h2>
        <div className="map-key">
          {legend.map(({ label, swatch, status, glyph, muted }) => (
            <span className="map-key-row" key={label}>
              <span aria-hidden="true" className="map-key-swatch" data-swatch={swatch} data-muted={muted || undefined}
                style={{ '--swatch-color': statusColor[status] } as CSSProperties} />
              {glyph && <span aria-hidden="true" className="map-key-glyph">{glyph}</span>}{label}
            </span>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function MapTip({ label, children }: { label: string; children: ReactNode }) {
  return <Tooltip><TooltipTrigger asChild>{children}</TooltipTrigger><TooltipContent side="left">{label}</TooltipContent></Tooltip>;
}
