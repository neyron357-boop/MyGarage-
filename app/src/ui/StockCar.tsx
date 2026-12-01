import { useState } from 'react';
import { stockCarFile } from '../domain/stockCars';

/** The address of the model's reference photo (public/cars), if its model has one. */
export function stockCarSrc(make: string, model: string): string | undefined {
  const file = stockCarFile(make, model);
  return file ? `${import.meta.env.BASE_URL}cars/${file}.jpg` : undefined;
}

/** Photos shown before: drawn at once when a list comes back, not faded in again. */
const loaded = new Set<string>();

/**
 * The model's reference photo laid over its place (v1.23, domain/stockCars.ts) — only where the car has no photo of
 * its own. Nothing when the model has none; gone when it does not load (offline, never kept): what is under it shows —
 * the car drawn. Fills its place (the place is `position: relative`), faded in once decoded, like a stored photo.
 */
export function StockCar({ make, model }: { make: string; model: string }) {
  const src = stockCarSrc(make, model);
  const [seen, setSeen] = useState<{ src: string; in?: boolean; gone?: boolean }>();
  if (!src) return null;
  const now = seen?.src === src ? seen : { src, in: loaded.has(src) };
  if (now.gone) return null;
  return (
    <img
      className="stock-car media-pic"
      data-in={now.in || undefined}
      src={src}
      alt=""
      decoding="async"
      loading="lazy"
      draggable={false}
      onLoad={(e) => {
        if (now.in) return;
        const img = e.currentTarget;
        void (img.decode ? img.decode().catch(() => undefined) : Promise.resolve()).then(() => {
          loaded.add(src);
          setSeen({ src, in: true });
        });
      }}
      onError={() => setSeen({ src, gone: true })}
    />
  );
}
