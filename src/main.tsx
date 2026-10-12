import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { loadAssetFiles, mapImagesReady } from './assets';
import { initAnalytics } from './app/analytics';
import './app/styles.css';

const gallery = new URLSearchParams(location.search).has('assets');
/** The asset browser (`/?assets`) is a development page, loaded only when asked for. */
const AssetGallery = lazy(() => import('./app/AssetGallery').then((m) => ({ default: m.AssetGallery })));
if (!gallery) initAnalytics();
// Image files that replace drawn assets must be ready before the map registers its images.
loadAssetFiles().finally(() => {
  // The map's images take a while to draw: start now, off the main thread, so they are ready by the time a game opens.
  if (!gallery) void mapImagesReady();
  createRoot(document.getElementById('root')!).render(
    gallery ? (
      <Suspense fallback={null}>
        <AssetGallery />
      </Suspense>
    ) : (
      <App />
    ),
  );
});
