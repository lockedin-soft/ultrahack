// The basemap uses the design tokens and leaves labels to the overlay.
import { layers, type Flavor } from '@protomaps/basemaps';
import { addProtocol, type StyleSpecification } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { cssToken } from './css';

/** The extract holds zoom levels 0 to 10. MapLibre overzooms level 10 tiles above that. */
const EXTRACT_MAX_ZOOM = 10;
export const BASEMAP_SOURCE = 'protomaps';

let registered = false;
/** Let MapLibre read pmtiles:// URLs with HTTP range requests. Runs once per page. */
export function registerPmtiles() {
  if (registered) return;
  addProtocol('pmtiles', new Protocol().tile);
  registered = true;
}

/** A dark Protomaps flavor from the DS tokens: quiet land, dark water, and roads only a little lighter than the land. */
function tokenFlavor(): Flavor {
  const t = cssToken;
  const land = t('--map-land'), water = t('--map-water'), minor = t('--map-road-minor'), major = t('--map-road-major'), highway = t('--map-road-highway');
  const rail = t('--map-rail'), boundary = t('--map-boundary'), label = t('--text-faint');
  return {
    background: water, earth: land, water,
    // Parks, woods, sites and other land use stay the colour of the land, so the status colours on top stay loud.
    park_a: land, park_b: land, hospital: land, industrial: land, school: land, wood_a: land, wood_b: land, pedestrian: land,
    scrub_a: land, scrub_b: land, glacier: land, sand: land, beach: land, zoo: land, military: land, pier: land,
    aerodrome: land, runway: minor, buildings: minor,
    tunnel_other_casing: land, tunnel_minor_casing: land, tunnel_link_casing: land, tunnel_major_casing: land, tunnel_highway_casing: land,
    tunnel_other: minor, tunnel_minor: minor, tunnel_link: minor, tunnel_major: major, tunnel_highway: highway,
    minor_service_casing: land, minor_casing: land, link_casing: land, major_casing_late: land, highway_casing_late: land,
    major_casing_early: land, highway_casing_early: land,
    other: minor, minor_service: minor, minor_a: minor, minor_b: minor, link: minor, major, highway, railway: rail,
    boundaries: boundary,
    bridges_other_casing: land, bridges_minor_casing: land, bridges_link_casing: land, bridges_major_casing: land, bridges_highway_casing: land,
    bridges_other: minor, bridges_minor: minor, bridges_link: minor, bridges_major: major, bridges_highway: highway,
    // Label colours are required by the type, but the symbol layers that use them are removed below.
    roads_label_minor: label, roads_label_minor_halo: land, roads_label_major: label, roads_label_major_halo: land,
    ocean_label: label, subplace_label: label, subplace_label_halo: land, city_label: label, city_label_halo: land,
    state_label: label, state_label_halo: land, country_label: label, address_label: label, address_label_halo: land,
  };
}

/** The MapLibre style of the basemap. Call it in the browser: it reads the tokens from the document. */
export function basemapStyle(url?: string, fallbackUrl?: string): StyleSpecification {
  if (!url) {
    const style: StyleSpecification = {
      version: 8,
      sources: {},
      layers: [{ id: 'water', type: 'background', paint: { 'background-color': cssToken('--map-water') } }],
    };
    if (fallbackUrl) {
      style.sources.land = { type: 'geojson', data: fallbackUrl };
      style.layers.push(
        { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': cssToken('--map-land') } },
        { id: 'country-boundaries', type: 'line', source: 'land', paint: { 'line-color': cssToken('--map-boundary') } },
      );
    }
    return style;
  }

  const river = cssToken('--map-river');
  const basemap = layers(BASEMAP_SOURCE, tokenFlavor(), { lang: 'en' })
    .filter((layer) => layer.type !== 'symbol')
    .map((layer) => layer.type === 'line' && (layer.id === 'water_river' || layer.id === 'water_stream')
      ? { ...layer, paint: { ...layer.paint, 'line-color': river } } : layer);
  return {
    version: 8,
    sources: { [BASEMAP_SOURCE]: { type: 'vector', url: `pmtiles://${url}`, maxzoom: EXTRACT_MAX_ZOOM } },
    layers: basemap,
  };
}

/** Check the PMTiles header before adding the vector source. An absent extract can resolve to the SPA HTML. */
export async function hasExtract(url: string, signal: AbortSignal) {
  try {
    const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]), headers: { Range: 'bytes=0-6' } });
    if (response.status !== 206) {
      await response.body?.cancel();
      return false;
    }
    return new TextDecoder().decode(await response.arrayBuffer()) === 'PMTiles';
  } catch {
    return false;
  }
}
