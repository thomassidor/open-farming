// Map markers: upright, screen-sized badges with a pointer underneath.
import { roundRect, type Ctx } from './draw';
import type { Shape } from './vehicles';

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
  g.shadowColor = 'rgba(0,0,0,0.4)';
  g.shadowBlur = 3;
  g.shadowOffsetY = 1;
  g.fillStyle = fill;
  g.fill();
  g.shadowColor = 'transparent';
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
  badge(g, '#2f6fb3');
  g.fillStyle = '#fff';
  roundRect(g, 7, 8.5, 7, 6, 1); // cab
  roundRect(g, 13, 11, 7, 3.5, 1); // bonnet
  g.beginPath();
  g.arc(10, 16.5, 3.3, 0, Math.PI * 2); // big rear wheel
  g.arc(18.2, 17.2, 2.2, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#2f6fb3';
  g.beginPath();
  g.arc(10, 16.5, 1.2, 0, Math.PI * 2);
  g.arc(18.2, 17.2, 0.8, 0, Math.PI * 2);
  g.fill();
  g.fillRect(8.5, 9.8, 4, 2.6); // window
});
