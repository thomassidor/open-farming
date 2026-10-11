// Small shared UI bits.
import type { ReactNode } from 'react';
import { assetSize, assetUrl } from '../assets';

/** An asset from the registry, scaled to fit a `size` px square, the same picture the map shows. */
export function AssetIcon({ id, size = 24, title }: { id: string; size?: number; title?: string }) {
  const { w, h } = assetSize(id);
  const k = size / Math.max(w, h, 1);
  return <img className="asset" src={assetUrl(id)} width={Math.round(w * k)} height={Math.round(h * k)} alt="" title={title} draggable={false} />;
}

/** A crop or soil texture as a small rounded swatch. */
export function TextureSwatch({ id, size = 14, title }: { id: string; size?: number; title?: string }) {
  return <i className="tex-swatch" title={title} style={{ width: size, height: size, backgroundImage: `url(${assetUrl(id)})` }} />;
}

/** The picture at the top of a shop tile: the asset standing on a patch of ground. */
export function TileArt({ id, ground = 'p-grass-3', size = 56 }: { id: string; ground?: string; size?: number }) {
  return (
    <span className="tile-art" style={{ backgroundImage: `url(${assetUrl(ground)})` }}>
      <AssetIcon id={id} size={size} />
    </span>
  );
}

export function Bar({ value, color, label }: { value: number; color?: string; label?: string }) {
  return (
    <div className="bar" title={label}>
      <div className="bar-fill" style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`, background: color }} />
    </div>
  );
}

export function SoilBar({ soil }: { soil: number }) {
  const label = soil > 0.85 ? 'Excellent' : soil > 0.7 ? 'Good' : soil > 0.55 ? 'Fair' : 'Poor';
  return (
    <span className="soil">
      <Bar value={soil} color="var(--soil)" /> <span className="muted">{label}</span>
    </span>
  );
}

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="section">
      <header>
        <h3>{title}</h3>
        {right}
      </header>
      {children}
    </section>
  );
}

export function t1(v: number) {
  return v >= 100 ? Math.round(v).toLocaleString('da-DK') : v.toFixed(1);
}
