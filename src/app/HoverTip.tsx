import { CROPS } from '../sim/data';
import { stageLabel } from '../sim/crops';
import { formatMoney, landPrice } from '../sim/economy';
import { ownerOf } from '../sim/state';
import { useStore } from './store';

export function HoverTip() {
  const hover = useStore((s) => s.hover);
  const region = useStore((s) => s.region);
  const placing = useStore((s) => s.placing || s.placingHives);
  useStore((s) => s.rev);
  const { game: g, me } = useStore.getState();
  if (!hover || !region || placing) return null;
  const info = region.info.get(hover.id);
  if (!info) return null;
  const owner = g ? ownerOf(g, hover.id) : undefined;
  const rival = owner && owner.id !== me ? owner : undefined;
  const f = owner?.fields[hover.id];
  return (
    <div className="hovertip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
      <strong>{info.ha.toFixed(1)} ha</strong>
      {rival && <span> · {rival.name}</span>}
      {f ? (
        <span>
          {' '}
          · {f.crop ? CROPS[f.crop].name : 'Bare'} · {stageLabel(f)}
        </span>
      ) : (
        <span> · {formatMoney(landPrice(info.ha, info.soil))}</span>
      )}
      <div className="muted">Soil {Math.round(info.soil * 100)}%{info.realCrop ? ` · ${info.realCrop}` : ''}</div>
    </div>
  );
}
