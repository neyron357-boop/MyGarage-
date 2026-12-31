import { Loader } from '@mantine/core';
import { IconCar, IconCheck, type Icon } from '@tabler/icons-react';
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import type { BodyShape } from '../../domain/carBody';
import type { PaintKey } from '../../domain/carColor';
import { placesOnStill, type CarPlace, type Spot } from '../../domain/carStill';
import { STILLS } from '../../domain/carStills.gen';
import type { Plate } from '../../domain/types';
import { useCarStill } from '../../ui/CarStill';

/*
 * «Машина вместо списка» (v1.148, the owner's №15 option 10: «списка нет. Касаетесь места на самой машине: VIN у стекла, пробег в салоне,
 * кузов — где царапина… снимок встаёт туда, где снят. Пунктир — нет, чёрное с галочкой — есть»): the job's car itself — its body, its
 * paint, its number (domain/carStill.ts: a picture, no 3D here) — with a mark in each corner and a line to its place on the car. A mark is
 * the button the row was; its place on the car is the same button.
 */

/** The stage's own measure: everything on it is a share of this, so a narrow phone has the same picture, smaller. */
const W = 358;
const H = 290;
/** The car's box on it, between the marks. */
const BOX = { x: 38, y: 62, w: 282, h: 176 };

type Corner = 'tl' | 'tr' | 'bl' | 'br';
const CORNERS: Record<CarPlace, Corner> = { vin: 'tl', odo: 'tr', body: 'bl', papers: 'br' };
/** The middle of each corner's mark — where its line goes from (the mark lies over the line). */
const MARKS: Record<Corner, [number, number]> = { tl: [81, 36], tr: [W - 81, 36], bl: [81, H - 36], br: [W - 81, H - 36] };

export interface SpotAt {
  corner: Corner;
  /** Its place on the car's picture (0–1). */
  at: Spot;
  /** A place on the car's picture → on the stage: for a style, and in the stage's own measure. */
  on: (s: Spot) => CSSProperties;
  xy: (s: Spot) => [number, number];
  /** A photo has room there: not over another place's, nor under a corner's mark. */
  clear: (s: Spot) => boolean;
}

/** One mark: dashed — not there yet, filled with a tick — there; the photo taken stands on the car. */
export function CarSpot({
  spot,
  button,
  icon: I,
  doneIcon: Done = IconCheck,
  label,
  done,
  look,
  due,
  busy,
  photo,
  bare,
}: {
  spot: SpotAt;
  /** What the row's button had: its tap, its hold, its words for a screen reader, its state. */
  button: ButtonHTMLAttributes<HTMLButtonElement> & { [data: `data-${string}`]: unknown };
  icon: Icon;
  doneIcon?: Icon;
  label: ReactNode;
  done?: boolean;
  /** Something is there, but not sure of itself — its symbol, not the tick. */
  look?: boolean;
  due?: string;
  busy?: boolean;
  photo?: ReactNode;
  /** The place has its own point already (a damage in its colour): no dot over it. */
  bare?: boolean;
}) {
  const [x, y] = spot.xy(spot.at);
  const [mx, my] = MARKS[spot.corner];
  const line = `M${mx} ${my} L${x.toFixed(1)} ${y.toFixed(1)}`;
  const Mark = done && !look ? Done : I;
  const { className, 'aria-label': _name, ...same } = button;
  return (
    <>
      <svg className="car-spot-line" viewBox={`0 0 ${W} ${H}`} fill="none" aria-hidden>
        <path d={line} data-under />
        <path d={line} />
        {!photo && !bare && <circle cx={x} cy={y} r={4.5} />}
      </svg>
      <button type="button" className="car-spot-on" data-corner={spot.corner} {...same} data-photo={photo ? true : undefined} style={spot.on(spot.at)} tabIndex={-1} aria-hidden>
        {photo && <span className="vin-thumb">{photo}</span>}
      </button>
      <button type="button" {...button} className={`chip vin-chip car-spot${className ? ` ${className}` : ''}`} data-corner={spot.corner} data-done={done || undefined} data-due={due}>
        {busy ? <Loader size={16} color="currentColor" /> : <Mark size={19} stroke={done ? 2.2 : 1.9} aria-hidden />}
        <span className="car-spot-word tnum">{label}</span>
      </button>
    </>
  );
}

/** The car with its marks; `children` gets each place's spot. */
export function CarStage({ shape, paint, plate, children }: { shape: BodyShape; paint?: PaintKey; plate?: Plate; children: (at: Record<CarPlace, SpotAt>) => ReactNode }) {
  const src = useCarStill(shape, paint, plate);
  const { w, h } = STILLS[shape];
  const k = Math.min(BOX.w / w, BOX.h / h);
  const box = { w: w * k, h: h * k, x: BOX.x + (BOX.w - w * k) / 2, y: BOX.y + (BOX.h - h * k) / 2 };
  const xy = (s: Spot): [number, number] => [box.x + s.x * box.w, box.y + s.y * box.h];
  const on = (s: Spot): CSSProperties => ({ left: `${(xy(s)[0] / W) * 100}%`, top: `${(xy(s)[1] / H) * 100}%` });
  const places = placesOnStill(shape);
  const spot = (p: CarPlace): SpotAt => ({
    corner: CORNERS[p],
    at: places[p],
    on,
    xy,
    clear: (s) => {
      const [x, y] = xy(s);
      const others = (Object.keys(places) as CarPlace[]).filter((o) => o !== p).map((o) => xy(places[o]));
      return others.every(([ox, oy]) => Math.hypot(ox - x, oy - y) >= 40) && Object.values(MARKS).every(([mx, my]) => Math.abs(mx - x) > 67 + 18 || Math.abs(my - y) > 22 + 18);
    },
  });
  const frame = { left: `${(box.x / W) * 100}%`, top: `${(box.y / H) * 100}%`, width: `${(box.w / W) * 100}%`, height: `${(box.h / H) * 100}%` };
  return (
    <div className="car-stage" data-shape={shape} data-paint={paint} data-car-stage={src ? 'ready' : src === null ? 'plain' : 'wait'}>
      {src ? (
        <img key={src} className="car-stage-pic" src={src} alt="" style={frame} draggable={false} />
      ) : (
        src === null && (
          <span className="car-stage-plain" style={frame} aria-hidden>
            <IconCar stroke={0.7} />
          </span>
        )
      )}
      {children({ vin: spot('vin'), odo: spot('odo'), body: spot('body'), papers: spot('papers') })}
    </div>
  );
}
