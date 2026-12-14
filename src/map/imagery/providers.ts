/**
 * Imagery providers. Add a new source by appending to PROVIDERS — nothing else in the
 * game knows which provider is active.
 */
export interface ImageryProvider {
  id: string;
  name: string;
  attribution: string;
  /** Where the credit links to: the data owner's page for the imagery. */
  attributionUrl?: string;
  /** Tile URL templates with {z}/{x}/{y}; `{token}` is replaced with the provider token. */
  tiles: string[];
  tileSize: number;
  maxZoom: number;
  /** If set, the provider needs a token: read from this env var or from in-game settings. */
  tokenEnv?: string;
  tokenHelp?: string;
}

export const PROVIDERS: ImageryProvider[] = [
  {
    id: 'dataforsyningen-orto',
    name: 'Danish orthophoto (Dataforsyningen)',
    // Dataforsyningen's terms (CC BY 4.0): name the owner, say CC BY, link to the data.
    attribution: 'Orthophoto © Klimadatastyrelsen, CC BY 4.0, via Dataforsyningen',
    attributionUrl: 'https://dataforsyningen.dk/',
    tiles: [
      'https://api.dataforsyningen.dk/orto_foraar_webm_DAF?service=WMTS&request=GetTile&version=1.0.0' +
        '&layer=orto_foraar_webm&style=default&format=image/jpeg&tilematrixset=DFD_GoogleMapsCompatible' +
        '&tilematrix={z}&tilerow={y}&tilecol={x}&token={token}',
    ],
    tileSize: 256,
    maxZoom: 20,
    tokenEnv: 'VITE_DATAFORSYNINGEN_TOKEN',
    tokenHelp: 'Create a free token at dataforsyningen.dk → "Mine tokens".',
  },
  {
    id: 'esri-world-imagery',
    name: 'Esri World Imagery',
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    tileSize: 256,
    maxZoom: 19,
  },
];

/** The provider's credit as MapLibre attribution HTML: a link when it has one. */
export function attributionHtml(p: ImageryProvider): string {
  return p.attributionUrl ? `<a href="${p.attributionUrl}" target="_blank" rel="noopener">${p.attribution}</a>` : p.attribution;
}

const LS_PROVIDER = 'of.imagery.provider';
const lsToken = (id: string) => `of.imagery.token.${id}`;

function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function lsSet(key: string, v: string | null) {
  try {
    if (v) localStorage.setItem(key, v);
    else localStorage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}

export function getProvider(id: string): ImageryProvider | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

export function getToken(p: ImageryProvider): string | null {
  if (!p.tokenEnv) return null;
  return lsGet(lsToken(p.id)) || (import.meta.env[p.tokenEnv] as string | undefined) || null;
}

export function setToken(p: ImageryProvider, token: string | null) {
  lsSet(lsToken(p.id), token?.trim() || null);
}

export function isUsable(p: ImageryProvider): boolean {
  return !p.tokenEnv || !!getToken(p);
}

/** The preferred provider: saved choice → env default → first usable. */
export function activeProvider(): ImageryProvider {
  const wanted = lsGet(LS_PROVIDER) || (import.meta.env.VITE_IMAGERY_PROVIDER as string | undefined) || PROVIDERS[0].id;
  const p = getProvider(wanted);
  if (p && isUsable(p)) return p;
  return PROVIDERS.find(isUsable)!;
}

export function saveProviderChoice(id: string) {
  lsSet(LS_PROVIDER, id);
}

export function tileUrls(p: ImageryProvider): string[] {
  const token = getToken(p) ?? '';
  return p.tiles.map((t) => t.replace('{token}', encodeURIComponent(token)));
}
