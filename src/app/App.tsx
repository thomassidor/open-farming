import { useEffect, useRef, useState } from 'react';
import { loadRegion, prefetchRegion } from '../geo/region';
import { MapView } from '../map/MapView';
import { TitleMap } from '../map/TitleMap';
import { DEFAULT_REGION, REGIONS } from '../geo/regions';
import { activeProvider } from '../map/imagery/providers';
import { SPEED_COUNT, useStore } from './store';
import { startLoop } from './loop';
import { createHost } from './hosting';
import type { GameHost } from '../host/host';
import { TopBar } from './TopBar';
import { FieldPanel } from './FieldPanel';
import { Dock } from './Dock';
import { Notifications } from './Notifications';
import { Panels } from './panels/Panels';
import { StartScreen } from './StartScreen';
import { HoverTip, moveHoverTip } from './HoverTip';
import { MapPopup } from './MapPopup';
import { Hints } from './Hints';
import { PlacementBar } from './PlacementBar';
import { Celebration } from './Celebration';
import { NameFarm } from './NameFarm';

export function App() {
  const mapEl = useRef<HTMLDivElement>(null);
  const titleEl = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const hasGame = useStore((s) => !!s.game?.farms[s.me]?.homeFieldId);
  const region = useStore((s) => s.region);
  const regionId = useStore((s) => s.regionId);
  const regionNeeded = useStore((s) => s.regionNeeded);
  const selectedFieldId = useStore((s) => s.selectedFieldId);

  // Until a region's fields are loaded, the start screen shows just its aerial imagery.
  const loaded = !!region;
  useEffect(() => {
    if (loaded || !titleEl.current) return;
    const place = REGIONS[regionId] ?? REGIONS[DEFAULT_REGION];
    const title = new TitleMap(titleEl.current, place, activeProvider());
    // Fetch the place's fields in the background once its imagery has had a moment to load.
    const prefetch = setTimeout(() => prefetchRegion(place.id), 1500);
    return () => {
      clearTimeout(prefetch);
      title.destroy();
    };
  }, [regionId, loaded]);

  // The map belongs to one region: choosing another place, or loading a save from one, rebuilds it.
  // Its fields and the game host load only once they are needed (`regionNeeded`).
  useEffect(() => {
    if (!regionNeeded) return;
    let stop: (() => void) | undefined;
    let view: MapView | undefined;
    let host: GameHost | undefined;
    let cancelled = false;
    setError(null);
    loadRegion(regionId)
      .then(async (region) => {
        if (cancelled) return;
        view = new MapView(mapEl.current!, region, activeProvider(), {
          onFieldClick(id) {
            useStore.getState().selectField(id);
          },
          onFieldHover(id, x, y) {
            // The store changes only when the field under the pointer does; the tip just follows the pointer.
            if ((useStore.getState().hover?.id ?? null) !== id) useStore.setState({ hover: id ? { id, x, y } : null });
            else if (id) moveHoverTip(x, y);
          },
          onPlace(type, fieldId, lon, lat, rotation, moving) {
            const st = useStore.getState();
            void st.send(moving ? { type: 'moveBuilding', buildingId: moving, fieldId, lon, lat, rotation } : { type: 'placeBuilding', building: type, fieldId, lon, lat, rotation }).then((ok) => ok && useStore.getState().setPlacing(null));
          },
          onPlaceHives(lon, lat) {
            const herdId = useStore.getState().placingHives;
            if (herdId) void useStore.getState().send({ type: 'placeHives', herdId, lon, lat }).then((ok) => ok && useStore.getState().setPlacingHives(null));
          },
          onPlaceError(msg) {
            useStore.getState().toast(msg, 'error');
          },
          onPick(pick, at) {
            // A leaping fish is caught at once; the sim decides what it was and what it fetches.
            if (pick?.pick === 'fish') {
              view?.catchFish(pick.fishId);
              // Good news goes only to the diary, but a catch is the click's whole point: show it as a card too.
              void useStore.getState().send({ type: 'catchFish' }).then((ok) => {
                const st = useStore.getState(), e = st.game?.farms[st.me]?.log.at(-1);
                if (ok && e) st.toast(e.msg, 'good');
              });
              return;
            }
            useStore.setState({ picked: pick ? { pick, at } : null });
          },
        });
        const [made] = await Promise.all([createHost(region), view.whenReady()]);
        host = made;
        if (cancelled) return host.dispose();
        const st = useStore.getState();
        const pending = st.pendingGame?.world.regionId === region.id ? st.pendingGame : null;
        st.attachHost(host);
        if (pending) await host.open({ state: pending });
        if (cancelled) return;
        useStore.setState((s) => ({ region, map: view, ...(pending ? { pendingGame: null } : {}), rev: s.rev + 1 }));
        const home = pending?.farms[st.me]?.homeFieldId;
        if (home) view.flyToField(home);
        stop = startLoop();
      })
      .catch((e) => setError(String(e?.message ?? e)));
    return () => {
      cancelled = true;
      stop?.();
      view?.destroy();
      if (host && useStore.getState().host === host) useStore.getState().attachHost(null);
      host?.dispose();
      useStore.setState({ region: null, map: null });
    };
  }, [regionId, regionNeeded]);

  // Keyboard: Esc cancels placement/selection, R rotates, space pauses, N toggles the day/night cycle.
  useEffect(() => {
    let prevSpeed = 2;
    const onKey = (e: KeyboardEvent) => {
      // Typing in a form field (or choosing from a list) isn't a shortcut.
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const st = useStore.getState();
      if (st.celebration && (e.key === 'Escape' || e.key === ' ')) {
        e.preventDefault();
        st.endCelebration();
        return;
      }
      if (e.key === 'Escape') {
        if (st.picked) useStore.setState({ picked: null });
        else if (st.placing) st.setPlacing(null);
        else if (st.placingHives) st.setPlacingHives(null);
        else if (st.panel) useStore.setState({ panel: null });
        else st.selectField(null);
      } else if ((e.key === 'r' || e.key === 'R') && st.placing) {
        st.setPlacing({ ...st.placing, rotation: (st.placing.rotation + (e.shiftKey ? -15 : 15)) % 360 });
      } else if (e.key === ' ' && st.game?.farms[st.me]?.homeFieldId) {
        e.preventDefault();
        if (st.speed === 0) useStore.setState({ speed: prevSpeed || 2 });
        else {
          prevSpeed = st.speed;
          useStore.setState({ speed: 0 });
        }
      } else if (e.key === 'n' || e.key === 'N') {
        st.toggleDayNight();
      } else if (e.key >= '1' && e.key <= String(SPEED_COUNT - 1) && e.key.length === 1 && st.game?.farms[st.me]?.homeFieldId) {
        useStore.setState({ speed: Number(e.key) });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <div ref={mapEl} className="map" />
      {!region && <div ref={titleEl} className="map" />}
      {regionNeeded && !region && !error && (
        <div className="map-loading" role="status">
          Loading the fields of {REGIONS[regionId]?.name ?? regionId}…
        </div>
      )}
      {error && <div className="fatal">Could not start: {error}</div>}
      {/* The start screen also covers loading a place's map, so the choices made on it survive switching places. */}
      {!hasGame && !error && <StartScreen />}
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
          <NameFarm />
        </>
      )}
      {region && <HoverTip />}
      {/* In a game the tray sits on the dock, by the Diary; without one (the start screen) it floats. */}
      {!(region && hasGame) && <Notifications floating />}
    </div>
  );
}
