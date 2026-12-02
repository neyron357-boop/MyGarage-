import { normalizePlate, PLATE_NAME } from '../../domain/plates';
import type { Plate } from '../../domain/types';

/*
 * The car's own number plate on the job card's 3D car (v1.38, the owner: «в 3D-модельке номер авто таким же должен быть, как
 * в настоящем»): a UAE long plate (520 × 110 mm) drawn on a canvas in its emirate's layout — the same layouts as `PlateText`
 * (ui/components.tsx): Dubai — «DUBAI» over the code letter; Abu Dhabi — the code in the red box, the name; Ras Al Khaimah —
 * the name first; the others — the code, the name in Arabic over Latin letters; then the number. A car with no plate has none.
 */

const W = 1040;
const H = 220;
const INK = '#101318';
const SANS = '-apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const PLATE = 'Oswald, "Arial Narrow", sans-serif';

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** The plate's picture (a canvas 1040 × 220), or none for a car without a number. */
export async function plateCanvas(plate: Plate | undefined): Promise<HTMLCanvasElement | undefined> {
  if (!plate) return undefined;
  const p = normalizePlate(plate);
  if (!p.number) return undefined;
  // The plate's own condensed face (bundled with the app); drawn with the fallback if it cannot be had.
  try {
    await document.fonts?.load(`600 160px Oswald`);
  } catch {
    // the fallback face
  }
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const e = PLATE_NAME[p.emirate] ? p.emirate : 'DXB';
  const frame = e === 'SHJ' ? 16 : 9;
  // White plate, black frame, a thin light line inside it (as the plate is pressed).
  roundRect(g, frame / 2 + 2, frame / 2 + 2, W - frame - 4, H - frame - 4, 22);
  g.fillStyle = '#ffffff';
  g.fill();
  g.textBaseline = 'middle';
  const mid = H / 2 + 4;
  const fit = (s: string, font: (px: number) => string, px: number, max: number) => {
    let size = px;
    g.font = font(size);
    while (size > 40 && g.measureText(s).width > max) {
      size -= 4;
      g.font = font(size);
    }
    return size;
  };
  const plateFont = (px: number) => `600 ${px}px ${PLATE}`;
  let x = 40;
  // The emirate's name: Arabic over Latin letters, centred on `cx`.
  const nameColumn = (cx: number) => {
    const n = PLATE_NAME[e];
    g.fillStyle = INK;
    g.textAlign = 'center';
    fit(n.ar, (s) => `700 ${s}px ${SANS}`, 52, 190);
    g.fillText(n.ar, cx, mid - 30);
    fit(n.lat, (s) => `800 ${s}px ${SANS}`, 32, 190);
    g.fillText(n.lat, cx, mid + 36);
    g.textAlign = 'left';
  };
  const nameWidth = () => {
    const n = PLATE_NAME[e];
    g.font = `700 52px ${SANS}`;
    const a = Math.min(190, g.measureText(n.ar).width);
    g.font = `800 32px ${SANS}`;
    return Math.max(a, Math.min(190, g.measureText(n.lat).width));
  };
  if (e === 'AUH') {
    // The code in the red box at the plate's left edge.
    const box = 180;
    g.save();
    roundRect(g, frame / 2 + 2, frame / 2 + 2, W - frame - 4, H - frame - 4, 22);
    g.clip();
    g.fillStyle = '#c8102e';
    g.fillRect(0, 0, box, H);
    g.restore();
    if (p.code) {
      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      fit(p.code, plateFont, 150, box - 30);
      g.fillText(p.code, box / 2 + 2, mid);
      g.textAlign = 'left';
    }
    const w = nameWidth();
    nameColumn(box + 24 + w / 2);
    x = box + 24 + w + 30;
  } else if (e === 'DXB') {
    // «DUBAI» over the code letter.
    g.fillStyle = INK;
    g.font = `900 46px ${SANS}`;
    const word = g.measureText('DUBAI').width;
    g.fillText('DUBAI', x, 62);
    let codeW = 0;
    if (p.code) {
      fit(p.code, plateFont, 124, 220);
      codeW = g.measureText(p.code).width;
      g.fillText(p.code, x, mid + 34);
    }
    x += Math.max(word, codeW) + 46;
  } else {
    const code = () => {
      if (!p.code) return;
      g.fillStyle = INK;
      fit(p.code, plateFont, 150, 220);
      g.fillText(p.code, x, mid);
      x += g.measureText(p.code).width + 28;
    };
    const name = () => {
      const w = nameWidth();
      nameColumn(x + w / 2);
      x += w + 30;
    };
    if (e === 'RAK') {
      name();
      code();
    } else {
      code();
      name();
    }
  }
  // The number: as large as the plate lets it, in the rest of its width.
  const room = W - 40 - x;
  g.fillStyle = INK;
  fit(p.number, plateFont, 176, room);
  g.textAlign = 'center';
  g.fillText(p.number, x + room / 2, mid);
  // The frame last (over the Abu Dhabi box's edge).
  roundRect(g, frame / 2 + 2, frame / 2 + 2, W - frame - 4, H - frame - 4, 22);
  g.lineWidth = frame;
  g.strokeStyle = INK;
  g.stroke();
  return c;
}
