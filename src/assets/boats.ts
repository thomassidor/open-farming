// Life on the bay: small sailing dinghies seen from above, and fish leaping out of the water.
import { SHADOWS, ellipse, noShadow, shadow, type Ctx, type Shape } from './draw';

/** A dinghy's hull and sail colours. */
export const DINGHIES: { hull: string; deck: string; sail: string }[] = [
  { hull: '#f4f1ea', deck: '#b98a5a', sail: '#fbfaf5' },
  { hull: '#2f5f8f', deck: '#c49a6c', sail: '#f3ead6' },
  { hull: '#c8a272', deck: '#9b6f45', sail: '#d9573b' },
];

/** About 4.5 m long, bow north; the sail is let out to one side, as if on a reach. */
export function dinghy({ hull, deck, sail }: (typeof DINGHIES)[number]): Shape {
  const w = 14, h = 26;
  return {
    w,
    h,
    draw(g: Ctx) {
      // A faint wake behind the stern.
      g.fillStyle = 'rgba(255,255,255,0.35)';
      ellipse(g, w / 2, h - 2.2, 2.6, 1.6);
      g.fill();
      shadow(g, SHADOWS.drop);
      g.fillStyle = hull;
      g.beginPath();
      g.moveTo(w / 2, 1.5);
      g.bezierCurveTo(w - 2, 6, w - 2.5, 17, w / 2 + 2.6, h - 3.5);
      g.lineTo(w / 2 - 2.6, h - 3.5);
      g.bezierCurveTo(2.5, 17, 2, 6, w / 2, 1.5);
      g.fill();
      noShadow(g);
      g.fillStyle = deck;
      g.beginPath();
      g.moveTo(w / 2, 6);
      g.bezierCurveTo(w - 4, 9, w - 4.4, 16, w / 2 + 1.8, h - 5.5);
      g.lineTo(w / 2 - 1.8, h - 5.5);
      g.bezierCurveTo(4.4, 16, 4, 9, w / 2, 6);
      g.fill();
      // The sail, swung out to starboard from the mast, with its boom along the foot.
      shadow(g, SHADOWS.faint);
      g.fillStyle = sail;
      g.beginPath();
      g.moveTo(w / 2, 8);
      g.quadraticCurveTo(w - 1, 13, w - 1.5, 19.5);
      g.lineTo(w / 2, 9.5);
      g.closePath();
      g.fill();
      noShadow(g);
      g.strokeStyle = 'rgba(60,45,30,0.8)';
      g.lineWidth = 0.7;
      g.beginPath();
      g.moveTo(w / 2, 8);
      g.lineTo(w - 1.5, 19.5);
      g.stroke();
      g.fillStyle = '#4a3a2a';
      g.beginPath();
      g.arc(w / 2, 8, 0.9, 0, Math.PI * 2);
      g.fill();
    },
  };
}

/** A silver fish mid-leap, head north, about 35 cm long (drawn larger than life so it can be caught). */
export const fish: Shape = {
  w: 10,
  h: 22,
  draw(g: Ctx) {
    shadow(g, SHADOWS.badge);
    const body = g.createLinearGradient(0, 0, 10, 0);
    body.addColorStop(0, '#30546e');
    body.addColorStop(0.45, '#b9cbd6');
    body.addColorStop(1, '#eef3f6');
    g.fillStyle = body;
    g.beginPath();
    g.moveTo(5, 1);
    g.bezierCurveTo(9, 4, 8.6, 12, 5.6, 17);
    g.lineTo(4.4, 17);
    g.bezierCurveTo(1.4, 12, 1, 4, 5, 1);
    g.fill();
    noShadow(g);
    // Tail fin.
    g.fillStyle = '#5d7d93';
    g.beginPath();
    g.moveTo(5, 16);
    g.lineTo(8.5, 21.5);
    g.lineTo(5, 19.5);
    g.lineTo(1.5, 21.5);
    g.closePath();
    g.fill();
    g.fillStyle = '#1b2a33';
    g.beginPath();
    g.arc(4, 4, 0.7, 0, Math.PI * 2);
    g.arc(6, 4, 0.7, 0, Math.PI * 2);
    g.fill();
  },
};

/** Rings spreading where a fish broke the water. */
export const splash: Shape = {
  w: 24,
  h: 24,
  draw(g: Ctx) {
    g.lineWidth = 1.4;
    for (const [r, a] of [
      [10.5, 0.45],
      [7, 0.7],
      [3.5, 0.9],
    ]) {
      g.strokeStyle = `rgba(255,255,255,${a})`;
      g.beginPath();
      g.arc(12, 12, r, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      g.beginPath();
      g.arc(12 + Math.cos(a) * 5, 12 + Math.sin(a) * 5, 0.9, 0, Math.PI * 2);
      g.fill();
    }
  },
};
