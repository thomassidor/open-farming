// Hover cards for crops and animals, with the essentials from the encyclopedia, and links into it.
import type { ReactNode } from 'react';
import { animalAsset, cropAsset } from '../assets';
import { CROPS, SPECIES, type CropId, type Species } from '../sim/data';
import { animalSummary, cropSummary, type EncyclopediaCtx, type EntryRef, type Fact, type Summary } from './encyclopedia';
import { useStore } from './store';
import { AssetIcon, TextureSwatch } from './ui';

/** Fact rows as a compact list. */
export function FactList({ facts, className = '' }: { facts: Fact[]; className?: string }) {
  return (
    <dl className={`fact-list ${className}`}>
      {facts.map((f) => (
        <div key={f.label} className="fact">
          <dt>{f.label}</dt>
          <dd className={f.tone ?? ''}>{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Card({ art, name, summary, extra }: { art: ReactNode; name: string; summary: Summary; extra?: ReactNode }) {
  return (
    <div className="info-card">
      <header>
        {art}
        <div>
          <strong>{name}</strong>
          <span className="muted small">{summary.tagline}</span>
        </div>
      </header>
      <FactList facts={summary.facts} />
      {extra}
      {summary.status && <p className={`small ${summary.status.tone ?? 'muted'}`}>{summary.status.value}</p>}
      <p className="muted small more">📖 More in the encyclopedia</p>
    </div>
  );
}

/** What matters when choosing a crop: sowing, yield, rotation, risks. `extra` adds lines for this field. */
export function CropCard({ id, ctx, extra }: { id: CropId; ctx?: EncyclopediaCtx; extra?: ReactNode }) {
  return <Card art={<TextureSwatch id={cropAsset(id)} size={34} />} name={CROPS[id].name} summary={cropSummary(id, ctx)} extra={extra} />;
}

/** What matters when choosing an animal: price, what it gives, feed, housing, young. */
export function AnimalCard({ id, ctx }: { id: Species; ctx?: EncyclopediaCtx }) {
  return <Card art={<AssetIcon id={animalAsset(id)} size={34} />} name={SPECIES[id].plural} summary={animalSummary(id, ctx)} />;
}

/** "📖 About winter wheat": opens the encyclopedia at that entry. */
export function AboutLink({ entry }: { entry: EntryRef }) {
  const name = entry.kind === 'crop' ? CROPS[entry.id].name : SPECIES[entry.id].plural;
  return (
    <button className="link-btn about-link" onClick={() => useStore.getState().openEncyclopedia(entry)}>
      📖 About {name.toLowerCase()}
    </button>
  );
}
