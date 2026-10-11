// Every registered asset on one page, for artists replacing them: open the app with `?assets`.
import { allAssets, assetUrl, type AssetGroup } from '../assets';

const GROUPS: { group: AssetGroup; title: string }[] = [
  { group: 'building', title: 'Buildings' },
  { group: 'vehicle', title: 'Vehicles' },
  { group: 'implement', title: 'Implements' },
  { group: 'animal', title: 'Animals' },
  { group: 'marker', title: 'Map markers' },
  { group: 'effect', title: 'Effects' },
  { group: 'texture', title: 'Crop and soil textures' },
];

export function AssetGallery() {
  const assets = allAssets();
  return (
    <div className="asset-gallery">
      <h1>Assets</h1>
      <p className="muted">
        Replace any of these by saving an image named <code>&lt;id&gt;.png</code> in <code>src/assets/files/</code>. Sizes are in CSS px; sprites face north.
      </p>
      {GROUPS.map(({ group, title }) => (
        <section key={group}>
          <h2>{title}</h2>
          <div className="grid">
            {assets
              .filter((a) => a.group === group)
              .map((a) => {
                const k = Math.min(3, 100 / Math.max(a.w, a.h)); // fit the stage, but don't blow small sprites up past 3×
                return (
                  <figure key={a.id}>
                    <div className="stage">
                      <img src={assetUrl(a.id)} width={a.w * k} height={a.h * k} alt="" />
                    </div>
                    <code>{a.id}</code>
                    <span className="muted">
                      {a.w}×{a.h} px{a.metres ? ` · ${a.metres.toFixed(1)} m` : ''}
                    </span>
                  </figure>
                );
              })}
          </div>
        </section>
      ))}
    </div>
  );
}
