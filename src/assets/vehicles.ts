// Vehicles and implements seen from above, pointing north (front at the top).
import { circle, mix, noShadow, roundRect, shadow, strokeLines, type Ctx, type Shape } from './draw';

/** Tractors and implements are drawn at this many CSS px per metre (a 5.5 m tractor is 32 px long). */
export const VEHICLE_PX_PER_M = 32 / 5.5;

const TYRE = '#1c1c1c';

/** A small (24×32 px) or large (28×38 px, twin rear wheels) tractor in the given body colour. */
export function tractor(body: string, large = false): Shape {
  if (!large) {
    return {
      w: 24,
      h: 32,
      draw(g) {
        shadow(g);
        g.fillStyle = TYRE;
        roundRect(g, 2, 17, 5, 11, 1.5); // rear wheels
        roundRect(g, 17, 17, 5, 11, 1.5);
        roundRect(g, 4.5, 4, 3.5, 7, 1); // front wheels
        roundRect(g, 16, 4, 3.5, 7, 1);
        noShadow(g);
        g.fillStyle = body;
        roundRect(g, 8, 2, 8, 16, 2); // bonnet
        roundRect(g, 6.5, 15, 11, 13, 2); // cab base
        g.fillStyle = '#d9eef7';
        roundRect(g, 8, 17, 8, 8, 1.5); // cab roof/glass
        g.fillStyle = '#ffffffaa';
        g.fillRect(8, 17, 8, 1.5);
        g.fillStyle = '#333';
        g.fillRect(11, 28, 2, 3); // hitch
      },
    };
  }
  return {
    w: 28,
    h: 38,
    draw(g) {
      shadow(g);
      g.fillStyle = TYRE;
      for (const x of [0, 4.6, 18.9, 23.5]) roundRect(g, x, 20, 4.5, 14, 1.5); // twin rear wheels
      roundRect(g, 5, 4, 4, 9, 1.2);
      roundRect(g, 19, 4, 4, 9, 1.2);
      noShadow(g);
      g.fillStyle = mix(TYRE, '#ffffff', 0.12);
      for (const x of [0, 4.6, 18.9, 23.5]) g.fillRect(x + 0.6, 26.5, 3.3, 1); // tread
      g.fillStyle = body;
      roundRect(g, 10, 1.5, 8, 20, 2);
      roundRect(g, 8, 18, 12, 15, 2);
      g.fillStyle = mix(body, '#000000', 0.3);
      g.fillRect(11.5, 3, 5, 1.2); // grille
      g.fillStyle = '#d9eef7';
      roundRect(g, 9.5, 20, 9, 9.5, 1.5);
      g.fillStyle = '#ffffffaa';
      g.fillRect(9.5, 20, 9, 1.5);
      g.fillStyle = '#333';
      g.fillRect(13, 33, 2, 4);
    },
  };
}

/** A combine harvester (36×40 px) with its header across the front. */
export function combine(body: string): Shape {
  return {
    w: 36,
    h: 40,
    draw(g) {
      shadow(g);
      g.fillStyle = '#c9a53a';
      roundRect(g, 1, 2, 34, 6, 1.5); // header
      noShadow(g);
      g.fillStyle = '#8a7420';
      for (let x = 3; x < 34; x += 3) g.fillRect(x, 3, 1, 4);
      shadow(g);
      g.fillStyle = TYRE;
      roundRect(g, 7, 10, 5, 10, 1.5);
      roundRect(g, 24, 10, 5, 10, 1.5);
      roundRect(g, 8.5, 29, 4, 7, 1);
      roundRect(g, 23.5, 29, 4, 7, 1);
      noShadow(g);
      g.fillStyle = body;
      roundRect(g, 10, 8, 16, 29, 2.5);
      g.fillStyle = '#d9eef7';
      roundRect(g, 12.5, 10, 11, 7, 1.5);
      g.fillStyle = mix(body, '#000000', 0.25);
      roundRect(g, 13, 20, 10, 12, 1.5); // grain tank
      g.fillStyle = '#444';
      g.fillRect(26, 22, 8, 2); // unloading auger
    },
  };
}

/** A self-propelled forage harvester (30×40 px): a wide maize header and a spout turned out to the side. */
export function forageHarvester(body: string): Shape {
  return {
    w: 30,
    h: 40,
    draw(g) {
      shadow(g);
      g.fillStyle = '#5a5a5a';
      roundRect(g, 1, 2, 28, 7, 1.5); // rotary maize header
      noShadow(g);
      g.fillStyle = '#c9c9c4';
      for (let x = 3.5; x < 28; x += 4.5) circle(g, x, 5.5, 1.8); // the row units' drums
      shadow(g);
      g.fillStyle = TYRE;
      roundRect(g, 5, 11, 5, 10, 1.5);
      roundRect(g, 20, 11, 5, 10, 1.5);
      roundRect(g, 6.5, 29, 4, 7, 1);
      roundRect(g, 19.5, 29, 4, 7, 1);
      noShadow(g);
      g.fillStyle = body;
      roundRect(g, 8, 9, 14, 28, 2.5);
      g.fillStyle = '#d9eef7';
      roundRect(g, 10, 11, 10, 6, 1.5); // cab glass
      g.fillStyle = mix(body, '#000000', 0.25);
      roundRect(g, 10.5, 24, 9, 10, 1.5); // engine hood
      // The discharge spout, swung out to blow chopped maize into a trailer alongside.
      g.strokeStyle = mix(body, '#000000', 0.15);
      g.lineWidth = 2.4;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(15, 20);
      g.quadraticCurveTo(24, 18, 29, 14);
      g.stroke();
      g.fillStyle = '#8fbf4a';
      circle(g, 29.2, 13.6, 1); // a puff of chopped maize
    },
  };
}

/** An ambient car (10×20 px). */
export function car(body: string): Shape {
  return {
    w: 10,
    h: 20,
    draw(g) {
      shadow(g);
      g.fillStyle = body;
      roundRect(g, 1, 1, 8, 18, 3);
      noShadow(g);
      g.fillStyle = '#2b3a44';
      roundRect(g, 2, 5, 6, 3.2, 1); // windscreen
      roundRect(g, 2.2, 13.5, 5.6, 2.4, 1); // rear window
      g.fillStyle = mix(body, '#ffffff', 0.25);
      roundRect(g, 2.2, 8.6, 5.6, 4.5, 1); // roof
      g.fillStyle = '#fff6c8';
      g.fillRect(1.8, 1.3, 1.6, 1); // headlights
      g.fillRect(6.6, 1.3, 1.6, 1);
    },
  };
}

/** Road traffic is drawn at this many CSS px per metre (a 4.5 m car is 20 px long). */
export const TRAFFIC_PX_PER_M = 20 / 4.5;

/** Windows and windscreens of road vehicles, seen from above. */
const GLASS = '#2b3a44';

/** A cab seen from above, `w` px wide at `x`, from `y` to `y + h`: windscreen, roof and mirrors. */
function cab(g: Ctx, body: string, x: number, y: number, w: number, h: number) {
  g.fillStyle = body;
  roundRect(g, x, y, w, h, 1.6);
  g.fillStyle = GLASS;
  roundRect(g, x + 0.8, y + 1, w - 1.6, 2.2, 0.6); // windscreen
  g.fillStyle = mix(body, '#ffffff', 0.2);
  roundRect(g, x + 1, y + 3.8, w - 2, h - 4.8, 1); // roof
  g.fillStyle = '#1e1e1e';
  g.fillRect(x - 0.7, y + 2, 0.8, 1.6); // mirrors
  g.fillRect(x + w - 0.1, y + 2, 0.8, 1.6);
  g.fillStyle = '#fff6c8';
  g.fillRect(x + 0.6, y + 0.3, 1.4, 0.8); // headlights
  g.fillRect(x + w - 2, y + 0.3, 1.4, 0.8);
}

/** Ribs across a long roof, every `step` px from `y0` to `y1`. */
function ribs(g: Ctx, colour: string, x: number, w: number, y0: number, y1: number, step: number) {
  g.fillStyle = colour;
  for (let y = y0; y < y1; y += step) g.fillRect(x, y, w, 0.5);
}

/** A delivery van (10×24 px, 5.4 m): a short bonnet, a long box roof and rear doors. */
export function van(body: string): Shape {
  return {
    w: 10,
    h: 24,
    draw(g) {
      shadow(g);
      g.fillStyle = body;
      roundRect(g, 1, 1, 8, 22, 2);
      noShadow(g);
      g.fillStyle = GLASS;
      roundRect(g, 1.8, 3.6, 6.4, 2.6, 0.8); // windscreen
      g.fillStyle = mix(body, '#ffffff', 0.18);
      roundRect(g, 1.8, 6.8, 6.4, 15.4, 1); // roof
      ribs(g, mix(body, '#000000', 0.12), 2, 6, 9, 21.5, 2.4);
      g.fillStyle = mix(body, '#000000', 0.3);
      g.fillRect(4.9, 20.5, 0.3, 2.4); // rear doors' seam
      g.fillStyle = '#1e1e1e';
      g.fillRect(0.3, 5, 0.9, 1.4); // mirrors
      g.fillRect(8.8, 5, 0.9, 1.4);
      g.fillStyle = '#fff6c8';
      g.fillRect(1.8, 1.3, 1.6, 0.9);
      g.fillRect(6.6, 1.3, 1.6, 0.9);
    },
  };
}

/** A rigid lorry (12×40 px, 9 m): a cab and a box body. */
export function lorry(cabColour: string, box: string): Shape {
  return {
    w: 12,
    h: 40,
    draw(g) {
      shadow(g);
      g.fillStyle = box;
      roundRect(g, 0.6, 10.5, 10.8, 28.8, 0.8);
      g.fillStyle = cabColour;
      roundRect(g, 1.2, 0.8, 9.6, 9, 1.6);
      noShadow(g);
      cab(g, cabColour, 1.2, 0.8, 9.6, 9);
      ribs(g, mix(box, '#000000', 0.1), 1.2, 9.6, 13, 39, 3);
    },
  };
}

/** An articulated lorry (12×74 px, 16.5 m): a tractor unit and a long curtain-sided trailer. */
export function articulated(cabColour: string, trailer: string): Shape {
  return {
    w: 12,
    h: 74,
    draw(g) {
      shadow(g);
      g.fillStyle = trailer;
      roundRect(g, 0.5, 12, 11, 61.4, 0.8);
      g.fillStyle = cabColour;
      roundRect(g, 1.2, 0.8, 9.6, 9.4, 1.6);
      noShadow(g);
      g.fillStyle = '#2a2a2a';
      g.fillRect(2.5, 10, 7, 2.2); // chassis between cab and trailer
      cab(g, cabColour, 1.2, 0.8, 9.6, 9.4);
      ribs(g, mix(trailer, '#000000', 0.12), 1, 10, 15, 72.5, 3.2);
      g.fillStyle = mix(trailer, '#ffffff', 0.25);
      g.fillRect(0.5, 12, 11, 0.8); // the trailer's front edge catching the light
    },
  };
}

/** A milk tanker (12×44 px, 10 m): a cab and a polished steel tank with a walkway and hatches. */
export function milkTanker(cabColour: string): Shape {
  return {
    w: 12,
    h: 44,
    draw(g) {
      shadow(g);
      g.fillStyle = '#b8bdc2';
      roundRect(g, 0.8, 11, 10.4, 32, 4.5);
      g.fillStyle = cabColour;
      roundRect(g, 1.2, 0.8, 9.6, 9, 1.6);
      noShadow(g);
      // The tank is round: light along its crown, darker to the sides.
      const steel = g.createLinearGradient(0.8, 0, 11.2, 0);
      steel.addColorStop(0, '#9aa0a6');
      steel.addColorStop(0.45, '#f1f3f4');
      steel.addColorStop(1, '#8d9399');
      g.fillStyle = steel;
      roundRect(g, 0.8, 11, 10.4, 32, 4.5);
      g.fillStyle = '#6e747a';
      g.fillRect(5.4, 13, 1.2, 28); // walkway
      g.fillStyle = '#c9cdd1';
      for (const y of [16, 27, 38]) circle(g, 6, y, 1.6); // hatches
      cab(g, cabColour, 1.2, 0.8, 9.6, 9);
    },
  };
}

/** A regional bus (12×54 px, 12 m): a long roof with hatches, an air-conditioning unit and glass all round. */
export function bus(body: string): Shape {
  return {
    w: 12,
    h: 54,
    draw(g) {
      shadow(g);
      g.fillStyle = body;
      roundRect(g, 0.6, 0.6, 10.8, 52.8, 2.2);
      noShadow(g);
      g.fillStyle = GLASS;
      roundRect(g, 1.2, 1.2, 9.6, 3, 1); // windscreen
      g.fillRect(0.6, 6, 0.7, 44); // side windows
      g.fillRect(10.7, 6, 0.7, 44);
      roundRect(g, 2, 51.2, 8, 1.6, 0.6); // rear window
      g.fillStyle = mix(body, '#ffffff', 0.35);
      roundRect(g, 1.6, 5, 8.8, 45.5, 1.2); // roof
      g.fillStyle = '#b9bec2';
      roundRect(g, 2.8, 17, 6.4, 9, 1); // air conditioning
      g.fillStyle = '#9ba1a6';
      for (let x = 3.6; x < 9; x += 1.6) g.fillRect(x, 18, 0.6, 7);
      g.fillStyle = mix(body, '#000000', 0.2);
      g.fillRect(3.5, 8, 5, 3.2); // roof hatches
      g.fillRect(3.5, 34, 5, 3.2);
      g.fillStyle = '#fff6c8';
      g.fillRect(1.6, 0.9, 1.6, 0.8);
      g.fillRect(8.8, 0.9, 1.6, 0.8);
    },
  };
}

/** Light sprites are drawn at 0.5 m per px (2 px per metre); `w` is 14 m across. */
export const CAR_GLOW = { w: 28, metresPerPx: 0.5 };

/** The glow sprite's height in CSS px for a vehicle `lengthM` long: the beams and the vehicle, centred. */
export const glowHeight = (lengthM: number) => Math.round(2 * lengthM + 71);

/**
 * Night: headlight beams ahead of a vehicle `lengthM` long and tail lights behind it, centred on
 * the vehicle. Drawn at 2 px per metre: 14 m wide, the beams reaching about 17 m ahead.
 */
export function vehicleGlow(lengthM: number): Shape {
  const h = glowHeight(lengthM);
  return {
    w: CAR_GLOW.w,
    h,
    draw(g) {
      const mid = h / 2;
      const front = mid - lengthM, back = mid + lengthM; // half the length, at 2 px per metre
      const beam = g.createLinearGradient(0, front - 0.5, 0, 2);
      beam.addColorStop(0, 'rgba(255,246,210,0.38)');
      beam.addColorStop(1, 'rgba(255,246,210,0)');
      g.fillStyle = beam;
      g.beginPath();
      g.moveTo(14 - 2, front);
      g.lineTo(14 + 2, front);
      g.lineTo(14 + 12, 2);
      g.lineTo(14 - 12, 2);
      g.closePath();
      g.fill();
      const spot = (x: number, y: number, rgb: string, r: number) => {
        const rg = g.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, `rgba(${rgb},0.95)`);
        rg.addColorStop(1, `rgba(${rgb},0)`);
        g.fillStyle = rg;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      };
      const half = lengthM > 6 ? 2.6 : 2; // lorries and buses are wider
      spot(14 - half, front, '255,250,225', 2.2);
      spot(14 + half, front, '255,250,225', 2.2);
      spot(14 - half, back, '255,40,30', 2.2);
      spot(14 + half, back, '255,40,30', 2.2);
    },
  };
}

// ---------------- implements (drawbar at the top, trailing behind a tractor) ----------------

/** A drawbar from the top centre down to the implement's frame at `y`. */
function drawbar(g: Ctx, w: number, y: number) {
  strokeLines(g, '#3a3a3a', 1.4, [
    [
      [w / 2 - 4, y],
      [w / 2, 0.8],
      [w / 2 + 4, y],
    ],
  ]);
}

/** A reversible plough: mouldboards set along a diagonal beam. */
const plough: Shape = {
  w: 22,
  h: 28,
  draw(g) {
    const frame = '#d06a1c';
    drawbar(g, 22, 6);
    shadow(g);
    g.fillStyle = frame;
    roundRect(g, 6, 4, 10, 4, 1); // headstock
    g.save();
    g.translate(11, 6);
    g.rotate(-0.32);
    roundRect(g, -1.4, 0, 2.8, 22, 1); // beam
    noShadow(g);
    for (let i = 0; i < 4; i++) {
      const y = 4 + i * 4.8;
      g.fillStyle = '#c4cace';
      g.beginPath();
      g.moveTo(-1.2, y);
      g.lineTo(-7.5, y + 1.2);
      g.lineTo(-7, y + 3.6);
      g.lineTo(-1.2, y + 3);
      g.closePath();
      g.fill();
      g.fillStyle = '#7e868c';
      g.fillRect(-7.4, y + 1.4, 1.2, 2); // share tip
    }
    g.restore();
    g.fillStyle = TYRE;
    roundRect(g, 17, 18, 3, 6, 1); // depth wheel
  },
};

/** A seed drill: a wide hopper over a row of coulters. */
const seeder: Shape = {
  w: 28,
  h: 18,
  draw(g) {
    const body = '#c22d24';
    drawbar(g, 28, 6);
    shadow(g);
    g.fillStyle = TYRE;
    roundRect(g, 0.5, 7, 3, 7, 1);
    roundRect(g, 24.5, 7, 3, 7, 1);
    g.fillStyle = body;
    roundRect(g, 3, 5, 22, 8, 1.5); // hopper
    noShadow(g);
    g.fillStyle = mix(body, '#ffffff', 0.25);
    roundRect(g, 4, 5.8, 20, 3, 1); // lid
    g.fillStyle = '#e8d9a0';
    g.fillRect(5, 9.5, 18, 2.2); // seed showing through the open hatch
    g.fillStyle = '#3a3a3a';
    for (let x = 3.5; x < 25; x += 2) g.fillRect(x, 13.5, 0.9, 3.5); // coulters
  },
};

/** A trailed disc mower: a long cutter bar under an orange guard. */
const mower: Shape = {
  w: 26,
  h: 16,
  draw(g) {
    const guard = '#e0a21f';
    drawbar(g, 26, 6);
    shadow(g);
    g.fillStyle = guard;
    roundRect(g, 1, 6, 24, 7, 2);
    noShadow(g);
    g.fillStyle = mix(guard, '#000000', 0.25);
    for (let x = 3.5; x < 24; x += 4) circle(g, x, 13.2, 1.7); // discs peeking out
    g.fillStyle = mix(guard, '#ffffff', 0.3);
    g.fillRect(2, 7, 22, 1.2);
    g.fillStyle = '#3a3a3a';
    g.fillRect(1, 12.6, 24, 0.8);
  },
};

/** A trailed potato harvester: sieve belts, a picking table and a bunker full of potatoes. */
const potatoHarvester: Shape = {
  w: 24,
  h: 40,
  draw(g) {
    const body = '#2e7d3a';
    drawbar(g, 24, 8);
    shadow(g);
    g.fillStyle = TYRE;
    roundRect(g, 0.5, 26, 4, 9, 1.5);
    roundRect(g, 19.5, 26, 4, 9, 1.5);
    g.fillStyle = body;
    roundRect(g, 5, 7, 14, 31, 2); // chassis
    noShadow(g);
    g.fillStyle = '#4a3a2a';
    g.fillRect(6.5, 8, 11, 9); // digging share and sieve belt
    g.fillStyle = '#6b5640';
    for (let y = 9; y < 17; y += 1.6) g.fillRect(6.5, y, 11, 0.6);
    g.fillStyle = mix(body, '#000000', 0.3);
    g.fillRect(4, 18, 16, 3); // picking table
    g.fillStyle = '#5a4a35';
    roundRect(g, 6, 22, 12, 14, 1.5); // bunker
    for (let i = 0; i < 26; i++) {
      g.fillStyle = i % 3 ? '#c9a86a' : '#b08f55';
      circle(g, 7.5 + ((i * 5.3) % 9), 23.5 + ((i * 3.7) % 11), 1.1);
    }
  },
};

/** A twin-disc fertiliser spreader: a hopper with two spinning discs behind. */
const spreader: Shape = {
  w: 20,
  h: 24,
  draw(g) {
    const body = '#3b6fb6';
    drawbar(g, 20, 5);
    shadow(g);
    g.fillStyle = body;
    roundRect(g, 2, 4, 16, 13, 1.5); // hopper rim
    noShadow(g);
    g.fillStyle = mix(body, '#000000', 0.35);
    g.fillRect(4.5, 6.5, 11, 8); // hopper sloping in
    g.fillStyle = '#eceae2';
    g.fillRect(6, 8, 8, 5); // fertiliser granules
    g.fillStyle = '#9aa3aa';
    circle(g, 6.5, 20, 3.2);
    circle(g, 13.5, 20, 3.2);
    for (const x of [6.5, 13.5]) {
      // spinner vanes
      strokeLines(g, '#5b636a', 0.7, [
        [
          [x - 2.6, 20],
          [x + 2.6, 20],
        ],
        [
          [x, 17.4],
          [x, 22.6],
        ],
      ]);
    }
  },
};

/** A round baler: a pickup reel at the front, the bale chamber behind. */
const baler: Shape = {
  w: 22,
  h: 28,
  draw(g) {
    const body = '#4a8a3a';
    drawbar(g, 22, 8);
    shadow(g);
    g.fillStyle = TYRE;
    roundRect(g, 0.5, 13, 3.5, 8, 1.2);
    roundRect(g, 18, 13, 3.5, 8, 1.2);
    g.fillStyle = '#3a3a3a';
    roundRect(g, 3, 7, 16, 3.5, 1); // pickup
    g.fillStyle = body;
    roundRect(g, 4, 9.5, 14, 17, 2.5); // chamber
    noShadow(g);
    g.fillStyle = mix(body, '#ffffff', 0.25);
    g.fillRect(5, 11, 12, 1.5);
    g.fillStyle = mix(body, '#000000', 0.25);
    g.fillRect(4, 22, 14, 1); // tailgate seam
    g.fillStyle = '#c9a85a';
    for (let x = 4; x < 18; x += 1.6) g.fillRect(x, 7.4, 0.7, 2.6); // pickup tines with straw
  },
};

/** A trailed field sprayer: a white tank and long booms folded out to either side. */
const sprayer: Shape = {
  w: 44,
  h: 22,
  draw(g) {
    const tank = '#f1efe8';
    drawbar(g, 44, 5);
    shadow(g);
    g.fillStyle = TYRE;
    roundRect(g, 14, 9, 3, 7, 1);
    roundRect(g, 27, 9, 3, 7, 1);
    g.fillStyle = tank;
    roundRect(g, 16, 4, 12, 13, 4); // tank
    noShadow(g);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    roundRect(g, 23, 5, 4, 11, 2); // shade on the tank's east side
    g.fillStyle = '#2f7fbf';
    circle(g, 22, 7, 1.4); // filler lid
    // Booms, a thin lattice reaching out across the crop.
    g.fillStyle = '#d0a21e';
    g.fillRect(1, 18, 42, 1.4);
    g.fillStyle = '#7d6a1a';
    for (let x = 2; x < 43; x += 3) g.fillRect(x, 19.4, 0.6, 1.2); // nozzles
    strokeLines(g, '#d0a21e', 0.6, [
      [
        [16, 15],
        [3, 18],
      ],
      [
        [28, 15],
        [41, 18],
      ],
    ]);
  },
};

/** A row hoe: a frame of sprung tines and little shields that run between the crop rows. */
const weeder: Shape = {
  w: 26,
  h: 16,
  draw(g) {
    const frame = '#2f6f9f';
    drawbar(g, 26, 5);
    shadow(g);
    g.fillStyle = frame;
    roundRect(g, 1, 4, 24, 3.4, 1); // tool bar
    noShadow(g);
    g.fillStyle = TYRE;
    roundRect(g, 0.5, 7.5, 2.5, 4.5, 1); // depth wheels
    roundRect(g, 23, 7.5, 2.5, 4.5, 1);
    g.strokeStyle = '#3a3a3a';
    g.lineWidth = 0.7;
    for (let x = 4.5; x < 22; x += 3) {
      g.beginPath(); // a sprung tine, curling back to its blade
      g.moveTo(x, 7.4);
      g.quadraticCurveTo(x + 1.2, 10, x, 13);
      g.stroke();
      g.fillStyle = '#c4cace';
      g.fillRect(x - 1, 12.8, 2, 1.4); // hoe blade
    }
  },
};

/** A water bowser: a round galvanised tank on one axle, with a hose reel at the back. */
const waterTank: Shape = {
  w: 20,
  h: 28,
  draw(g) {
    drawbar(g, 20, 5);
    shadow(g);
    g.fillStyle = TYRE;
    roundRect(g, 0.5, 13, 3.5, 8, 1.2);
    roundRect(g, 16, 13, 3.5, 8, 1.2);
    g.fillStyle = '#9aa3a8';
    roundRect(g, 3, 4.5, 14, 21, 6); // the tank, seen from above
    noShadow(g);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    roundRect(g, 5, 6, 3, 18, 1.5); // light along its curve
    g.fillStyle = 'rgba(0,0,0,0.15)';
    roundRect(g, 13, 6, 3, 18, 1.5);
    g.fillStyle = '#5b636a';
    circle(g, 10, 9, 1.8); // filler hatch
    g.fillStyle = '#2f6f9f';
    roundRect(g, 6.5, 24.5, 7, 2.5, 1); // hose reel
  },
};

/** A flat farm trailer loaded with round bales and a few sacks of grain. */
const trailer: Shape = {
  w: 22,
  h: 30,
  draw(g) {
    drawbar(g, 22, 5);
    shadow(g);
    g.fillStyle = TYRE;
    roundRect(g, 0.5, 14, 3.5, 8, 1.2);
    roundRect(g, 18, 14, 3.5, 8, 1.2);
    g.fillStyle = '#7a5a3c';
    roundRect(g, 2.5, 4.5, 17, 24, 1.2); // the bed
    noShadow(g);
    g.fillStyle = mix('#7a5a3c', '#000000', 0.25);
    for (let y = 7; y < 28; y += 3) g.fillRect(3.5, y, 15, 0.5); // boards
    for (const [x, y] of [[7, 9.5], [15, 9.5], [7, 17.5], [15, 17.5]]) {
      g.fillStyle = '#c9a85a';
      circle(g, x, y, 3.6); // round bale
      g.fillStyle = '#a88a44';
      circle(g, x, y, 1.6);
    }
    g.fillStyle = '#e4dccb';
    roundRect(g, 5, 23, 5, 3.5, 1); // grain sacks
    roundRect(g, 12, 23, 5, 3.5, 1);
  },
};

/** Implements that a tractor pulls, keyed by machine type. */
export const IMPLEMENTS = { plow: plough, seeder, mower, potatoHarvester, spreader, baler, sprayer, weeder, waterTank, trailer };
export type ImplementType = keyof typeof IMPLEMENTS;

/** A tractor with an implement hitched behind it, as one sprite. */
export function rig(t: Shape, impl: Shape): Shape {
  const overlap = 2; // the drawbar tucks under the tractor's hitch
  const w = Math.max(t.w, impl.w);
  return {
    w,
    h: t.h + impl.h - overlap,
    draw(g) {
      g.save();
      g.translate((w - impl.w) / 2, t.h - overlap);
      impl.draw(g);
      g.restore();
      g.save();
      g.translate((w - t.w) / 2, 0);
      t.draw(g);
      g.restore();
    },
  };
}
