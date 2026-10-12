import { useEffect, useRef, useState } from 'react';
import { loadRegion } from '../geo/region';
import { REGIONS } from '../geo/regions';
import { MapView } from '../map/MapView';
import { activeProvider } from '../map/imagery/providers';
import { moveBuilding, placeBuilding } from '../sim/commands';
import { useStore } from './store';
import { startLoop } from './loop';
import { TopBar } from './TopBar';
import { FieldPanel } from './FieldPanel';
import { Dock } from './Dock';
import { Panels } from './panels/Panels';
import { StartScreen } from './StartScreen';
import { Toasts } from './Toasts';
import { HoverTip } from './HoverTip';
import { MapPopup } from './MapPopup';
import { Hints } from './Hints';
import { PlacementBar } from './PlacementBar';
import { Celebration } from './Celebration';

export function App() {
  const mapEl = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const hasGame = useStore((s) => !!s.game?.homeFieldId);
  const region = useStore((s) => s.region);
  const regionId = useStore((s) => s.regionId);
  const selectedFieldId = useStore((s) => s.selectedFieldId);

  // The map belongs to one region: choosing another place, or loading a save from one, rebuilds it.
  useEffect(() => {
    let stop: (() => void) | undefined;
    let view: MapView | undefined;
    let cancelled = false;
    setError(null);
    loadRegion(regionId)
      .then(async (region) => {
        if (cancelled) return;
        view = new MapView(mapEl.current!, region, activeProvider(), {
          onFieldClick(id) {
            const st = useStore.getState();
            st.map?.setSelected(id);
            useStore.setState({ selectedFieldId: id });
          },
          onFieldHover(id, x, y) {
            useStore.setState({ hover: id ? { id, x, y } : null });
          },
          onPlace(type, fieldId, lon, lat, rotation, moving) {
            const st = useStore.getState();
            const ok = st.act((g) => (moving ? moveBuilding(g, moving, fieldId, lon, lat, rotation) : placeBuilding(g, type, fieldId, lon, lat, rotation)));
            if (ok) {
              useStore.setState({ placing: null });
              st.map?.setPlacement(null);
            }
          },
          onPlaceError(msg) {
            useStore.getState().toast(msg, 'error');
          },
          onPick(pick, at) {
            useStore.setState({ picked: pick ? { pick, at } : null });
          },
        });
        await view.whenReady();
        if (cancelled) return;
        const st = useStore.getState();
        const pending = st.pendingGame?.regionId === region.id ? st.pendingGame : null;
        useStore.setState({ region, map: view, ...(pending ? { game: pending, pendingGame: null, rev: st.rev + 1 } : {}) });
        if (pending?.homeFieldId) view.flyToField(pending.homeFieldId);
        stop = startLoop();
      })
      .catch((e) => setError(String(e?.message ?? e)));
    return () => {
      cancelled = true;
      stop?.();
      view?.destroy();
      useStore.setState({ region: null, map: null });
    };
  }, [regionId]);

  // Keyboard: Esc cancels placement/selection, R rotates, space pauses, N toggles the day/night cycle.
  useEffect(() => {
    let prevSpeed = 2;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const st = useStore.getState();
      if (st.celebration && (e.key === 'Escape' || e.key === ' ')) {
        e.preventDefault();
        st.endCelebration();
        return;
      }
      if (e.key === 'Escape') {
        if (st.picked) useStore.setState({ picked: null });
        else if (st.placing) {
          useStore.setState({ placing: null });
          st.map?.setPlacement(null);
        } else if (st.panel) useStore.setState({ panel: null });
        else {
          st.map?.setSelected(null);
          useStore.setState({ selectedFieldId: null });
        }
      } else if ((e.key === 'r' || e.key === 'R') && st.placing) {
        const placing = { ...st.placing, rotation: (st.placing.rotation + (e.shiftKey ? -15 : 15)) % 360 };
        useStore.setState({ placing });
        st.map?.setPlacement(placing.type, placing.rotation, placing.moving);
      } else if (e.key === ' ' && st.game?.homeFieldId) {
        e.preventDefault();
        if (st.speed === 0) useStore.setState({ speed: prevSpeed || 2 });
        else {
          prevSpeed = st.speed;
          useStore.setState({ speed: 0 });
        }
      } else if (e.key === 'n' || e.key === 'N') {
        st.toggleDayNight();
      } else if (e.key >= '1' && e.key <= '4' && st.game?.homeFieldId) {
        useStore.setState({ speed: Number(e.key) });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <div ref={mapEl} className="map" />
      {error && <div className="fatal">Could not start: {error}</div>}
      {!region && !error && <div className="loading">Loading the fields of {REGIONS[regionId]?.name ?? regionId}…</div>}
      {region && !hasGame && <StartScreen />}
      {region && hasGame && (
        <>
          <TopBar />
          {/* Keyed by field, so the choices made in its tasks (crop, product, baling) don't carry over to the next field. */}
          <FieldPanel key={selectedFieldId ?? ''} />
          <Dock />
          <Panels />
          <Hints />
          <PlacementBar />
          <MapPopup />
          <Celebration />
        </>
      )}
      {region && <HoverTip />}
      <Toasts />
    </div>
  );
}
