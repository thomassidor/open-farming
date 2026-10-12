import { CROPS } from '../sim/data';
import { stageLabel } from '../sim/crops';
import { formatMoney, landPrice } from '../sim/economy';
import { ownerOf } from '../sim/state';
import { useStore } from './store';

/** Where the tip is drawn from, beside the pointer. */
const OFFSET = 14;
let tipEl: HTMLDivElement | null = null;

/** Move the shown tip to follow the pointer, without a re-render (the hovered field is the same). */
export function moveHoverTip(x: number, y: number) {
  if (!tipEl) return;
  tipEl.style.left = `${x + OFFSET}px`;
  tipEl.style.top = `${y + OFFSET}px`;
}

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
    <div className="hovertip" ref={(el) => void (tipEl = el)} style={{ left: hover.x + OFFSET, top: hover.y + OFFSET }}>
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
