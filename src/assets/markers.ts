// Map markers: upright, screen-sized badges with a pointer underneath.
import { SHADOWS, noShadow, roundRect, shadow, type Ctx, type Shape } from './draw';
import { HIRE_COLOUR } from './palette';

/** Markers are drawn on a 28 px grid and scaled up to this size, so they read at a glance. */
const MARKER_PX = 40;

function marker(draw: (g: Ctx) => void): Shape {
  return {
    w: MARKER_PX,
    h: Math.round((MARKER_PX * 30) / 28),
    draw(g) {
      g.scale(MARKER_PX / 28, MARKER_PX / 28);
      draw(g);
    },
  };
}

/** A round badge with a pointer underneath, as markers on the map are usually drawn. */
function badge(g: Ctx, fill: string) {
  // One outline: round the top from where the pointer joins on the right to where it joins
  // on the left, then down to the tip. Drawn as a single shape so it fills solid.
  const cx = 14, cy = 13, r = 11;
  const join = Math.asin(9.5 / r); // the pointer meets the circle 9.5 px below its centre
  g.beginPath();
  g.arc(cx, cy, r, join, Math.PI - join, true);
  g.lineTo(cx, 28.6);
  g.closePath();
  shadow(g, SHADOWS.badge);
  g.fillStyle = fill;
  g.fill();
  noShadow(g);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 1.6;
  g.lineJoin = 'round';
  g.stroke();
}

/** Field work ordered, machines not out yet: an hourglass. */
export const markerWaiting = marker((g) => {
  badge(g, '#c9792b');
  g.fillStyle = '#fff';
  g.beginPath();
  g.moveTo(9, 6.5);
  g.lineTo(19, 6.5);
  g.lineTo(14.6, 13);
  g.lineTo(19, 19.5);
  g.lineTo(9, 19.5);
  g.lineTo(13.4, 13);
  g.closePath();
  g.fill();
  g.fillStyle = '#c9792b';
  g.beginPath(); // sand: mostly still in the top
  g.moveTo(10.8, 7.9);
  g.lineTo(17.2, 7.9);
  g.lineTo(14, 11.6);
  g.closePath();
  g.moveTo(14, 16.2);
  g.lineTo(16.6, 18.4);
  g.lineTo(11.4, 18.4);
  g.closePath();
  g.fill();
});

/** A contractor's yard: a little tractor in the contractor blue. */
export const markerYard = marker((g) => {
  badge(g, HIRE_COLOUR);
  g.fillStyle = '#fff';
  roundRect(g, 7, 8.5, 7, 6, 1); // cab
  roundRect(g, 13, 11, 7, 3.5, 1); // bonnet
  g.beginPath();
  g.arc(10, 16.5, 3.3, 0, Math.PI * 2); // big rear wheel
  g.arc(18.2, 17.2, 2.2, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = HIRE_COLOUR;
  g.beginPath();
  g.arc(10, 16.5, 1.2, 0, Math.PI * 2);
  g.arc(18.2, 17.2, 0.8, 0, Math.PI * 2);
  g.fill();
  g.fillRect(8.5, 9.8, 4, 2.6); // window
});

// ---- Field signs: what a field needs, shown on the map when the player turns them on ----

/** Ready to harvest: a ripe ear of grain. */
export const markerHarvest = marker((g) => {
  badge(g, '#b8901c');
  g.strokeStyle = '#fff';
  g.lineWidth = 1.4;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(14, 21);
  g.lineTo(14, 7.5);
  g.stroke();
  g.fillStyle = '#fff';
  for (const y of [8.5, 11.5, 14.5]) {
    for (const side of [-1, 1]) {
      g.beginPath();
      g.ellipse(14 + side * 2.3, y + 1, 1.7, 2.6, side * 0.5, 0, Math.PI * 2);
      g.fill();
    }
  }
});

/** Ready to sow: seeds falling into a furrow. */
export const markerSow = marker((g) => {
  badge(g, '#4f8a3a');
  g.fillStyle = '#fff';
  // Seeds dropping in a slanting line onto flat ground.
  for (const [x, y] of [[10.5, 7], [13, 10.5], [15.5, 14]] as const) {
    g.beginPath();
    g.ellipse(x, y, 1.5, 2.1, -0.5, 0, Math.PI * 2);
    g.fill();
  }
  g.fillRect(7, 18, 14, 2.2);
  g.beginPath();
  g.ellipse(18, 16.6, 1.5, 1.2, 0, 0, Math.PI * 2); // a seed landed
  g.fill();
});

/** Ready to mow: blades of grass. */
export const markerMow = marker((g) => {
  badge(g, '#5f9e3f');
  g.fillStyle = '#fff';
  for (const [x, h, lean] of [[9.5, 9, -2.5], [14, 12, 0.5], [18.5, 9.5, 2.5]] as const) {
    g.beginPath();
    g.moveTo(x - 2, 20);
    g.quadraticCurveTo(x - 0.5, 20 - h / 2, x + lean, 20 - h);
    g.quadraticCurveTo(x + 0.5, 20 - h / 2, x + 2, 20);
    g.closePath();
    g.fill();
  }
});

/** Ready to plough: turned furrows. */
export const markerPlough = marker((g) => {
  badge(g, '#8a5a2b');
  g.strokeStyle = '#fff';
  g.lineWidth = 1.7;
  g.lineCap = 'round';
  for (const y of [9, 13, 17]) {
    g.beginPath();
    g.moveTo(7.5, y + 1.5);
    g.quadraticCurveTo(11, y - 2, 14, y + 0.5);
    g.quadraticCurveTo(17, y + 2.5, 20.5, y - 1);
    g.stroke();
  }
});

/** Needs crop care: a beetle. */
export const markerCare = marker((g) => {
  badge(g, '#b9412f');
  g.strokeStyle = '#fff';
  g.lineWidth = 1.2;
  g.lineCap = 'round';
  g.beginPath();
  for (const y of [11, 14, 17]) {
    g.moveTo(10, y);
    g.lineTo(7, y - 1.5);
    g.moveTo(18, y);
    g.lineTo(21, y - 1.5);
  }
  g.moveTo(12.6, 7.4);
  g.lineTo(11, 5.6);
  g.moveTo(15.4, 7.4);
  g.lineTo(17, 5.6);
  g.stroke();
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(14, 8.6, 2.3, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.ellipse(14, 14.2, 4.6, 5.6, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#b9412f';
  g.fillRect(13.5, 9.5, 1, 10);
  for (const [x, y] of [[12, 12.5], [16, 12.5], [12.2, 16.2], [15.8, 16.2]] as const) {
    g.beginPath();
    g.arc(x, y, 0.9, 0, Math.PI * 2);
    g.fill();
  }
});

/** Low fertility: a sack of fertiliser. */
export const markerFertilise = marker((g) => {
  badge(g, '#6d5aa6');
  g.fillStyle = '#fff';
  g.beginPath();
  g.moveTo(11.5, 9);
  g.lineTo(16.5, 9);
  g.quadraticCurveTo(20.5, 13, 19.5, 18.5);
  g.quadraticCurveTo(14, 20.5, 8.5, 18.5);
  g.quadraticCurveTo(7.5, 13, 11.5, 9);
  g.closePath();
  g.fill();
  roundRect(g, 11, 6, 6, 2.2, 1); // the tied neck
  g.fillStyle = '#6d5aa6';
  for (const [x, y] of [[12, 13.5], [16, 13.5], [14, 16.5]] as const) {
    g.beginPath();
    g.arc(x, y, 1.1, 0, Math.PI * 2);
    g.fill();
  }
});

/** The animals need you (no grass, no water, out in the cold): an exclamation mark. */
export const markerAnimals = marker((g) => {
  badge(g, '#c0612b');
  g.fillStyle = '#fff';
  roundRect(g, 12.4, 6, 3.2, 9.5, 1.6);
  g.beginPath();
  g.arc(14, 18.6, 1.9, 0, Math.PI * 2);
  g.fill();
});
