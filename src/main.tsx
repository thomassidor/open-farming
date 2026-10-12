import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { AssetGallery } from './app/AssetGallery';
import { loadAssetFiles } from './assets';
import { initAnalytics } from './app/analytics';
import './app/styles.css';

const gallery = new URLSearchParams(location.search).has('assets');
if (!gallery) initAnalytics();
// Image files that replace drawn assets must be ready before the map registers its images.
loadAssetFiles().finally(() => createRoot(document.getElementById('root')!).render(gallery ? <AssetGallery /> : <App />));
