import { db } from '../db/db';
import { formatPlate } from '../domain/plates';
import { buildPartsReport } from '../domain/parts/report';
import type { PartState } from '../domain/parts/types';
import { blobToDataUrl, cardBlob } from '../services/media';
import { getSettings } from '../services/settings';
import { partsReportPdf } from './partsReport';

/** The job's parts as this device has them of the garage's server, with their photos — the paper of pdf/partsReport.tsx (v1.133). */
export async function renderPartsReport(orderId: string, ids: string[]): Promise<Blob> {
  const [order, rows, garage, suppliers] = await Promise.all([db.orders.get(orderId), db.partChecks.bulkGet(ids), getSettings(), db.suppliers.toArray()]);
  const parts = rows.filter((p): p is PartState & { _t?: number } => !!p && 'events' in p);
  const v = order ? await db.vehicles.get(order.vehicleId) : undefined;
  const report = buildPartsReport(
    parts,
    { number: order?.number ?? '', car: [v?.make, v?.model, v?.year].filter(Boolean).join(' '), plate: v?.plate ? formatPlate(v.plate, 'en') : '', vin: v?.vin },
    { names: suppliers.map((s) => s.name) },
  );
  const media = [...new Set(parts.flatMap((p) => p.proofs.map((x) => x.media)))];
  const photos: Record<string, string> = {};
  // (one by one: a dozen photos at once are more than a phone holds)
  for (const id of media) {
    const blob = await cardBlob(id).catch(() => undefined);
    if (blob?.type.startsWith('image/')) photos[id] = await blobToDataUrl(blob);
  }
  return partsReportPdf({ report, garage, photos });
}
