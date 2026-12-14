// The map behind the start screen: just the aerial imagery of the chosen place, shown straight
// away. The place's fields, roads and game host load only once they are needed (`MapView`).
import * as maplibregl from 'maplibre-gl';
import type { RegionDef } from '../geo/regions';
import { attributionHtml, tileUrls, type ImageryProvider } from './imagery/providers';

/** A still view of a place's imagery, with no game data. Call `destroy()` to remove it. */
export class TitleMap {
  private map: maplibregl.Map;

  constructor(container: HTMLElement, place: RegionDef, provider: ImageryProvider) {
    this.map = new maplibregl.Map({
      container,
      center: place.center,
      zoom: 14,
      interactive: false,
      attributionControl: { compact: true },
      style: {
        version: 8,
        sources: {
          imagery: { type: 'raster', tiles: tileUrls(provider), tileSize: provider.tileSize, maxzoom: provider.maxZoom, attribution: attributionHtml(provider) },
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': '#3d4a35' } },
          { id: 'imagery', type: 'raster', source: 'imagery', paint: { 'raster-fade-duration': 300 } },
        ],
      },
    });
  }

  /** Show another place. */
  moveTo(place: RegionDef) {
    this.map.jumpTo({ center: place.center });
  }

  destroy() {
    this.map.remove();
  }
}
