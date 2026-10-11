// Small shared UI bits.
import type { ReactNode } from 'react';
import { animalAsset, assetSize, assetUrl, buildingAsset, cropAsset, machineAsset } from '../assets';
import type { BuildingType, CropId, MachineType, Species } from '../sim/data';
import type { NodeArt, UnlockKind } from '../sim/progress';
import { useStore } from './store';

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

/** A crop, machine, building or animal as a round picture, for the farm book and celebrations. Perks show a symbol. */
export function UnlockArt({ kind, id, size = 48 }: { kind: UnlockKind | 'perk' | 'symbol'; id: string; size?: number }) {
  const style = { width: size, height: size };
  if (kind === 'crop') return <span className="unlock-art crop" style={{ ...style, backgroundImage: `url(${assetUrl(cropAsset(id as CropId))})` }} />;
  if (kind === 'symbol' || kind === 'perk') {
    return (
      <span className="unlock-art symbol" style={{ ...style, fontSize: size * 0.5 }}>
        {kind === 'perk' ? (id === 'organic' ? '🌿' : '✍️') : id}
      </span>
    );
  }
  const asset = kind === 'machine' ? machineAsset(id as MachineType) : kind === 'building' ? buildingAsset(id as BuildingType) : animalAsset(id as Species);
  return (
    <span className="unlock-art" style={{ ...style, backgroundImage: `url(${assetUrl(kind === 'machine' ? 'p-stubble' : 'p-grass-3')})` }}>
      <AssetIcon id={asset} size={size * 0.78} />
    </span>
  );
}

/** On a shop tile for something not learned yet: which farm book node it needs. */
export function LockedNote({ node }: { node: string }) {
  return (
    <span className="locked-note">
      🔒 Learn <b>{node}</b>
    </span>
  );
}

/** Open the farm book, for clicks on locked things. */
export function openFarmBook() {
  useStore.setState({ panel: 'progress' });
}

/** A farm book node's badge picture. */
export function NodeArtView({ art, size }: { art: NodeArt; size?: number }) {
  return art.kind === 'symbol' ? <UnlockArt kind="symbol" id={art.symbol} size={size} /> : <UnlockArt kind={art.kind} id={art.id} size={size} />;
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
