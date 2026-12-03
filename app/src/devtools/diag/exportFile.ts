import { db } from '../../db/db';
import { canShareFile, downloadFile } from '../../ui/share';
import { cleanFile } from './clean';
import { fileStem } from './build';
import type { DiagFile, KeptRec } from './schema';

/*
 * «Отправить файл»: the phone's share sheet where files can be shared (iPhone over HTTPS — «Сохранить в Файлы»,
 * AirDrop, a messenger the user picks), otherwise a download of a local file. Nothing is sent anywhere by itself.
 * v1.42: the file is the ZIP made when the recording stopped (build.ts) — handed over right in the tap, nothing is made
 * then (iOS refuses the share sheet after a wait). A recording kept by v1.41 — its JSON, as then.
 */

/** The header as an indented block, then one event per line — readable as text, valid as JSON. */
export function diagText(f: DiagFile): string {
  const { events, ...head } = f;
  const top = JSON.stringify(head, null, 2);
  const lines = events.map((e) => '    ' + JSON.stringify(e));
  return `${top.slice(0, -2)},\n  "events": [\n${lines.join(',\n')}\n  ]\n}\n`;
}

export function diagFileName(f: DiagFile): string {
  const d = new Date(f.env.startedAt);
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = Number.isNaN(d.getTime()) ? 'recording' : `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  return `mygarage-diag-${stamp}.json`;
}

export function diagFile(f: DiagFile): File {
  const clean = cleanFile(f, new Set(db.tables.map((t) => t.name)));
  return new File([diagText(clean)], diagFileName(clean), { type: 'application/json' });
}

export type SaveWay = 'share' | 'download';

/** How «Отправить файл» will hand the file over on this device. */
export function saveWay(): SaveWay {
  return canShareFile(new File(['{}'], 'diag.zip', { type: 'application/zip' })) ? 'share' : 'download';
}

/** The file of a kept recording: its ZIP, or (kept by v1.41) its JSON. */
export function keptFile(rec: KeptRec): File | null {
  if (rec.blob) return new File([rec.blob], `${fileStem(rec.env.startedAt)}.zip`, { type: 'application/zip' });
  if (rec.file) return diagFile(rec.file);
  return null;
}

/** 'shared' — the share sheet did its work; 'cancelled' — closed without choosing; 'downloaded' — a local file. */
export async function saveDiag(rec: KeptRec): Promise<'shared' | 'cancelled' | 'downloaded' | 'none'> {
  const file = keptFile(rec);
  if (!file) return 'none';
  if (canShareFile(file)) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return 'cancelled';
      // Refused (no tap left, a type it will not take): the file is downloaded instead.
    }
  }
  downloadFile(file);
  return 'downloaded';
}
