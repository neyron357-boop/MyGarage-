import { deskFolderOf, DESK_FOLDERS, orderChats, type DeskFolder, type WaChat, type Who } from '../domain/whatsapp';
import type { Phrase } from '../domain/quickReplies';
import type { ChatRoles } from '../domain/whatsapp';
import { askPhrases } from './whatsapp';

/*
 * The manager's quick replies on the PC (v1.93): his frequent phrases by the four folders, counted by the garage's server
 * (server/src/myPhrases.mjs) from the chats the app names (each folder's 30 newest), kept on this computer for 12 hours
 * (`mygarage.quickReplies`: his own short phrases only — no message of anyone else) and read again in the background.
 */

const KEY = 'mygarage.quickReplies';
const FRESH_MS = 12 * 3600_000;
export type QuickPhrases = Partial<Record<DeskFolder, Phrase[]>>;
interface Kept {
  at: number;
  folders: QuickPhrases;
}

function kept(): Kept | null {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Kept | null;
    return k && typeof k.at === 'number' && k.folders ? k : null;
  } catch {
    return null;
  }
}

let asking: Promise<QuickPhrases> | null = null;
const subs = new Set<() => void>();
export const onQuickReplies = (f: () => void) => (subs.add(f), () => void subs.delete(f));

/** The phrases now (kept ones at once); stale or none — the server asked in the background, once at a time. */
export function quickReplies(chats: WaChat[], people: Map<string, Who>, roles: ChatRoles): QuickPhrases {
  const k = kept();
  if ((!k || Date.now() - k.at > FRESH_MS) && !asking && chats.length) {
    asking = ask(chats, people, roles)
      .catch(() => k?.folders ?? {})
      .finally(() => {
        asking = null;
      });
  }
  return k?.folders ?? {};
}

async function ask(chats: WaChat[], people: Map<string, Who>, roles: ChatRoles): Promise<QuickPhrases> {
  const folders: Record<DeskFolder, string[]> = { customers: [], suppliers: [], personal: [], work: [] };
  for (const c of orderChats(chats.filter((x) => !x.archived))) {
    const f = deskFolderOf(c, people, roles);
    if (folders[f].length < 30) folders[f].push(c.id);
  }
  const r = (await askPhrases(folders)) as { folders?: QuickPhrases };
  const got: QuickPhrases = {};
  for (const f of DESK_FOLDERS) got[f] = (r.folders?.[f] ?? []).filter((p) => p && typeof p.text === 'string');
  try {
    localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), folders: got }));
  } catch {
    // full: shown this time only
  }
  subs.forEach((f) => f());
  return got;
}

/** Not wanted on this computer (×): the row is not shown until it is wanted again. */
const OFF = 'mygarage.quickReplies.off';
export const quickRepliesOff = (): boolean => localStorage.getItem(OFF) === '1';
export function setQuickRepliesOff(off: boolean): void {
  if (off) localStorage.setItem(OFF, '1');
  else localStorage.removeItem(OFF);
  subs.forEach((f) => f());
}
