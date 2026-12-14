import { REGIONS } from '../geo/regions';
import { PROVIDERS } from '../map/imagery/providers';
import { CHANGELOG } from './changelog';

/** "12 Oct 2026" from an ISO date, without the viewer's time zone shifting the day. */
function formatDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** What the game is, where its name comes from, whose data it uses and what's new. Shown in a panel and on the start screen. */
export function About() {
  const places = Object.values(REGIONS).map((r) => r.name);
  return (
    <div className="about">
      <p>
        <strong>Barley Bay</strong> is a calm farming game on real Danish fields. Choose a field, fence it in, plough, sow and harvest, keep animals and grow your
        farm one hectare at a time, at your own pace or alongside neighbouring farms.
      </p>
      <p>
        You can farm around {places.slice(0, -1).join(', ')} or {places[places.length - 1]}. The fields, roads and buildings are the real ones, seen from above in
        aerial photographs.
      </p>

      <h3>The name</h3>
      <p>
        Barley for the fields, bay for the sea they run down to. Denmark is never far from the coast, and a farm here can take a dinghy out as well as bring in
        the harvest.
      </p>

      <h3>Made by</h3>
      <p>
        Barley Bay is made by Thomas René Sidor. Questions, ideas and bug reports are welcome at{' '}
        <a href="mailto:mail@thomassidor.com">mail@thomassidor.com</a>.
      </p>

      <h3>What’s new</h3>
      <div className="changelog">
        {CHANGELOG.map((e) => (
          <section key={e.date}>
            <h4>{formatDay(e.date)}</h4>
            <ul>
              {e.changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <h3>Thanks to</h3>
      <p className="muted small">
        Fields © Landbrugsstyrelsen (Marker 2026) · Roads and buildings © OpenStreetMap contributors
        {PROVIDERS.map((p) => (
          <span key={p.id}>
            {' · '}
            {p.attributionUrl ? (
              <a href={p.attributionUrl} target="_blank" rel="noopener">
                {p.attribution}
              </a>
            ) : (
              p.attribution
            )}
          </span>
        ))}
      </p>
    </div>
  );
}
