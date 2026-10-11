// Farm animals seen from above, pointing north (head at the top), lit from the north-west.
import { circle, ellipse, hash, mix, noShadow, shadow, type Ctx } from './draw';
import type { Shape } from './vehicles';

type P = [number, number];

/** A closed Catmull-Rom spline through `pts`, so the outline passes exactly through each point. */
function spline(g: Ctx, pts: P[]) {
  const n = pts.length;
  const at = (i: number) => pts[(i + n) % n];
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    g.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
  }
  g.closePath();
}

/** A body outline from `[y, half-width]` stations, nose to tail, mirrored about `cx`. */
function outline(g: Ctx, cx: number, st: [number, number][]) {
  const right = st.map(([y, hw]): P => [cx + hw, y]);
  const left = [...st].reverse().map(([y, hw]): P => [cx - hw, y]);
  // a point on the axis at each end keeps the nose and rump round rather than pinched
  spline(g, [[cx, st[0][0] - 0.6], ...right, [cx, st[st.length - 1][0] + 0.6], ...left]);
}

/** An irregular blob (a Holstein patch, a smear of mud), the same every time for a given seed. */
function blob(g: Ctx, x: number, y: number, r: number, seed: number, stretch = 1) {
  const pts: P[] = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const k = r * (0.65 + hash(seed * 31 + i) * 0.6);
    pts.push([x + Math.cos(a) * k * stretch, y + Math.sin(a) * k]);
  }
  spline(g, pts);
  g.fill();
}

/** Round the shape: lit along the west flank and spine, in shade down the east flank. */
function shade(g: Ctx, cx: number, hw: number, top: number, bottom: number, strength = 1) {
  const x = g.createLinearGradient(cx - hw, 0, cx + hw, 0);
  x.addColorStop(0, `rgba(0,0,0,${0.12 * strength})`);
  x.addColorStop(0.28, `rgba(255,255,255,${0.16 * strength})`);
  x.addColorStop(0.55, 'rgba(255,255,255,0)');
  x.addColorStop(1, `rgba(0,0,0,${0.32 * strength})`);
  g.fillStyle = x;
  g.fillRect(cx - hw - 1, top, hw * 2 + 2, bottom - top);
}

/** Fill the path that `trace` draws, with a drop shadow, then paint `inside` clipped to it. */
function body(g: Ctx, trace: () => void, fill: string, inside?: () => void) {
  shadow(g);
  trace();
  g.fillStyle = fill;
  g.fill();
  noShadow(g);
  if (!inside) return;
  g.save();
  trace();
  g.clip();
  inside();
  g.restore();
}

/** Like `body`, with only a faint shadow: heads lie over the neck, and a full shadow draws a collar. */
function headOn(g: Ctx, trace: () => void, fill: string, inside: () => void) {
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.25)';
  g.shadowBlur = 1;
  g.shadowOffsetX = 0.5;
  g.shadowOffsetY = 0.5;
  trace();
  g.fillStyle = fill;
  g.fill();
  g.restore();
  g.save();
  trace();
  g.clip();
  inside();
  g.restore();
}

interface CowLook {
  coat: string;
  /** Holstein: black patches on white, a black head with a white blaze. */
  holstein?: boolean;
  /** Hereford: a white face. */
  whiteFace?: boolean;
}

/** A cow (20×34 px): narrow shoulders, deep ribs, bony hips, the head low with ears out sideways. */
function cow(look: CowLook): Shape {
  const cx = 10;
  const trunk: [number, number][] = [[8.5, 2.4], [12, 5], [16, 6.6], [21, 6.9], [24.5, 6.4], [27, 6.8], [30, 5], [32, 2.4]];
  const head: [number, number][] = [[1.2, 2.1], [2.8, 2.5], [5.5, 2.2], [8, 3.1], [10, 2.5]];
  const dark = '#24211f';
  const headCoat = look.holstein ? dark : look.coat;
  return {
    w: 20,
    h: 34,
    draw(g) {
      // tail, under the rump
      g.strokeStyle = mix(look.coat, '#000000', 0.35);
      g.lineWidth = 0.8;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(cx, 31);
      g.quadraticCurveTo(cx + 0.9, 32.4, cx + 0.5, 33.2);
      g.stroke();
      g.fillStyle = look.holstein ? dark : mix(look.coat, '#000000', 0.45);
      ellipse(g, cx + 0.5, 33.3, 0.7, 0.6);

      body(g, () => outline(g, cx, trunk), look.coat, () => {
        if (look.holstein) {
          g.fillStyle = dark;
          blob(g, 6.2, 14.5, 3.4, 1, 0.9);
          blob(g, 14, 19, 3.6, 2, 0.8);
          blob(g, 6.5, 24, 2.6, 3);
          blob(g, 13.5, 28.5, 2.8, 4);
        }
        shade(g, cx, 7.5, 9, 33);
        g.fillStyle = 'rgba(255,255,255,0.1)';
        ellipse(g, cx - 4.8, 26.6, 1.5, 1.1); // hook bones
        ellipse(g, cx + 4.8, 26.6, 1.5, 1.1);
        g.fillStyle = 'rgba(255,255,255,0.12)';
        g.fillRect(cx - 0.45, 12, 0.9, 19); // spine
      });

      // ears sit just behind the poll and point out and a little back
      for (const s of [-1, 1]) {
        g.fillStyle = mix(headCoat, '#000000', 0.1);
        ellipse(g, cx + s * 4.3, 8.6, 1.9, 0.95, s * 0.3);
        g.fillStyle = '#d99c90';
        ellipse(g, cx + s * 4.5, 8.7, 1, 0.45, s * 0.3);
      }
      headOn(g, () => outline(g, cx, head), headCoat, () => {
        g.fillStyle = '#f3efe6';
        if (look.whiteFace) g.fillRect(0, 0, 20, 8.6);
        if (look.holstein) {
          g.beginPath(); // a blaze, wide on the forehead and narrowing down the face
          g.moveTo(cx - 1.4, 8.4);
          g.lineTo(cx + 1.4, 8.4);
          g.lineTo(cx + 0.5, 3.2);
          g.lineTo(cx - 0.5, 3.2);
          g.closePath();
          g.fill();
        }
        shade(g, cx, 3.2, 0, 11, 0.8);
      });
      g.fillStyle = '#e4ab9c';
      ellipse(g, cx, 1.7, 1.9, 1.15); // muzzle
      g.fillStyle = 'rgba(60,20,20,0.5)';
      circle(g, cx - 0.85, 1.3, 0.32);
      circle(g, cx + 0.85, 1.3, 0.32);
    },
  };
}

/** A Holstein dairy cow. */
export const dairyCow = cow({ coat: '#f5f2ea', holstein: true });

/** A beef suckler cow, Hereford style: deep red with a white face. */
export const beefCow = cow({ coat: '#8b3d20', whiteFace: true });

/** A sheep (14×20 px): a thick, lumpy fleece and a dark, Suffolk-style face with ears out sideways. */
export const sheep: Shape = {
  w: 14,
  h: 20,
  draw(g) {
    const cx = 7, wool = '#eee8d8', face = '#2a2420';
    // the head pokes out in front of the fleece
    for (const s of [-1, 1]) {
      g.fillStyle = face;
      ellipse(g, cx + s * 2.2, 4.4, 1.5, 0.65, s * 0.5); // ears, out and back
    }
    headOn(g, () => outline(g, cx, [[1, 0.9], [2.4, 1.3], [4.4, 1.7], [6.2, 1.5]]), face, () => shade(g, cx, 1.7, 0, 7, 1.2));

    // fleece: an oval with a lumpy edge
    const lumps: P[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = i % 2 ? 1 : 0.9;
      lumps.push([cx + Math.cos(a) * 5.6 * r, 12.4 + Math.sin(a) * 6.9 * r]);
    }
    body(g, () => spline(g, lumps), wool, () => {
      // tufts of wool: soft dark and light dabs
      for (let i = 0; i < 26; i++) {
        const x = cx - 5 + hash(i * 2 + 40) * 10, y = 6 + hash(i * 2 + 41) * 13;
        g.fillStyle = i % 2 ? 'rgba(120,100,70,0.08)' : 'rgba(255,255,255,0.45)';
        circle(g, x, y, 0.9 + hash(i + 90) * 0.5);
      }
      shade(g, cx, 6, 5, 20, 1.1);
    });
  },
};

/** A free-range pig (14×22 px): long and round, ears flopped forward, a snout and a curly tail. */
export const pig: Shape = {
  w: 14,
  h: 22,
  draw(g) {
    const cx = 7, skin = '#f0b2a4';
    g.strokeStyle = mix(skin, '#000000', 0.25);
    g.lineWidth = 0.6;
    g.lineCap = 'round';
    g.beginPath(); // curly tail
    g.moveTo(cx, 20.4);
    g.bezierCurveTo(cx + 1.6, 20.6, cx + 1.6, 21.9, cx + 0.5, 21.6);
    g.stroke();

    const trace = () => outline(g, cx, [[1.2, 1.6], [3, 2.4], [5.5, 3.9], [8.5, 5], [13, 5.3], [17, 4.8], [19.5, 3.4], [20.6, 1.6]]);
    body(g, trace, skin, () => {
      g.fillStyle = 'rgba(140,100,64,0.22)'; // mud from rooting about outdoors
      blob(g, cx + 2.6, 15.5, 1.9, 7, 1.2);
      blob(g, cx - 3, 11.5, 1.2, 8);
      shade(g, cx, 5.3, 0, 22);
    });
    // ears flop forward over the eyes
    for (const s of [-1, 1]) {
      g.fillStyle = mix(skin, '#9a5048', 0.18);
      ellipse(g, cx + s * 2.3, 4.6, 1.15, 1.9, s * 0.45);
      g.fillStyle = 'rgba(255,255,255,0.22)';
      ellipse(g, cx + s * 2.1, 4.3, 0.45, 1.1, s * 0.45);
    }
    g.fillStyle = mix(skin, '#c0605a', 0.3);
    ellipse(g, cx, 1, 1.55, 0.95); // snout
    g.fillStyle = 'rgba(90,30,30,0.6)';
    circle(g, cx - 0.55, 1, 0.28);
    circle(g, cx + 0.55, 1, 0.28);
  },
};

/** A laying hen (8×10 px): a plump brown body, a red comb, and tail feathers cocked up behind. */
export const hen: Shape = {
  w: 8,
  h: 10,
  draw(g) {
    const cx = 4, plumage = '#a8582a';
    // tail feathers fanned up behind
    g.fillStyle = mix(plumage, '#000000', 0.35);
    ellipse(g, cx, 8.6, 1.6, 1.1);
    body(g, () => outline(g, cx, [[2.6, 1.1], [4, 2.6], [6, 2.9], [7.8, 2.2], [8.8, 1]]), plumage, () => {
      g.fillStyle = 'rgba(255,220,170,0.35)'; // folded wings catch the light
      ellipse(g, cx - 1.6, 6, 0.8, 1.9, 0.2);
      ellipse(g, cx + 1.6, 6, 0.8, 1.9, -0.2);
      shade(g, cx, 2.9, 2, 9, 0.9);
    });
    headOn(g, () => outline(g, cx, [[0.8, 0.6], [1.6, 1.1], [3, 1]]), mix(plumage, '#ffffff', 0.1), () => shade(g, cx, 1.1, 0, 3, 0.8));
    g.fillStyle = '#d72e2e';
    ellipse(g, cx, 1.5, 0.45, 0.8); // comb
    g.fillStyle = '#e9b23a';
    ellipse(g, cx, 0.35, 0.35, 0.45); // beak
  },
};

/** A dairy goat (12×20 px): slim, white, with swept-back horns and long ears. */
export const goat: Shape = {
  w: 12,
  h: 20,
  draw(g) {
    const cx = 6, coat = '#f1ece2';
    g.strokeStyle = mix(coat, '#000000', 0.3);
    g.lineWidth = 0.6;
    g.lineCap = 'round';
    g.beginPath(); // a short tail flicked up
    g.moveTo(cx, 18.6);
    g.lineTo(cx + 0.3, 19.6);
    g.stroke();
    body(g, () => outline(g, cx, [[6, 2], [8, 3.2], [11, 3.8], [15, 3.7], [18, 3], [19, 1.8]]), coat, () => {
      shade(g, cx, 3.8, 5, 20);
      g.fillStyle = 'rgba(255,255,255,0.15)';
      g.fillRect(cx - 0.35, 8, 0.7, 10); // spine
    });
    // long ears out sideways, and horns sweeping back over the neck
    for (const s of [-1, 1]) {
      g.fillStyle = mix(coat, '#c9b8a0', 0.4);
      ellipse(g, cx + s * 2.2, 4.4, 1.5, 0.55, s * 0.35);
      g.strokeStyle = '#8b7a62';
      g.lineWidth = 0.7;
      g.beginPath();
      g.moveTo(cx + s * 0.7, 4);
      g.quadraticCurveTo(cx + s * 1.4, 5.6, cx + s * 1.1, 7);
      g.stroke();
    }
    headOn(g, () => outline(g, cx, [[0.6, 0.8], [2, 1.3], [4.2, 1.5], [6, 1.3]]), coat, () => shade(g, cx, 1.5, 0, 6, 0.9));
    g.fillStyle = '#d8b8a8';
    ellipse(g, cx, 0.9, 0.8, 0.5); // muzzle
  },
};

/** A beehive (10×10 px) seen from above: a white box with a sloping tin roof and a few bees about. */
export const beehive: Shape = {
  w: 10,
  h: 10,
  draw(g) {
    shadow(g);
    g.fillStyle = '#f2ead6';
    g.fillRect(1.5, 2, 7, 6.5); // the hive box
    noShadow(g);
    g.fillStyle = '#9aa3aa';
    g.fillRect(1, 1.5, 8, 3.6); // tin roof, north half lit
    g.fillStyle = '#7c858c';
    g.fillRect(1, 5.1, 8, 3.4);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(1, 5, 8, 0.4); // ridge
    g.fillStyle = '#3a2a14';
    g.fillRect(3.5, 8.6, 3, 0.6); // entrance slot
    // bees coming and going
    for (const [x, y] of [[2, 9.4], [7.6, 9.2], [8.8, 0.8]] as [number, number][]) {
      g.fillStyle = '#e8b52a';
      ellipse(g, x, y, 0.55, 0.38);
      g.fillStyle = '#2a2014';
      g.fillRect(x - 0.1, y - 0.38, 0.2, 0.76);
    }
  },
};
