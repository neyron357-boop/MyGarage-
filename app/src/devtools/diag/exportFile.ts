import { db } from '../../db/db';
import { canShareFile, downloadFile } from '../../ui/share';
import { cleanFile } from './clean';
import type { DiagFile } from './schema';

/*
 * «Сохранить JSON»: the phone's share sheet where files can be shared (iPhone over HTTPS — «Сохранить в Файлы»,
 * AirDrop, a messenger the user picks), otherwise a download of a local file. Nothing is sent anywhere by itself.
 * The file is made right in the tap, without waiting (iOS refuses the share sheet after a wait).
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

/** How «Сохранить JSON» will hand the file over on this device. */
export function saveWay(): SaveWay {
  return canShareFile(new File(['{}'], 'diag.json', { type: 'application/json' })) ? 'share' : 'download';
}

/** 'shared' — the share sheet did its work; 'cancelled' — closed without choosing; 'downloaded' — a local file. */
export async function saveDiag(f: DiagFile): Promise<'shared' | 'cancelled' | 'downloaded'> {
  const file = diagFile(f);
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
