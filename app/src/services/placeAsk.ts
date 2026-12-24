import { notifyAi } from './ai';
import { deleteWaForAll, onOutboxFaces, type OutboxFace } from './whatsapp';

/*
 * «Скиньте локацию» answered by the garage's server itself (v1.120, server/src/placeAsk.mjs — the reading, the sending and all its
 * rules are there; the app may be closed). Here — only its word on an open app: the AI's card «Локация отправлена», a tap — the chat,
 * «Отменить» — the messages taken back for everyone, as WhatsApp allows.
 */

/** Just now: the queue's list read later names old ones too. */
const FRESH_MS = 60_000;
const said = new Set<string>();

function heard(faces: OutboxFace[]) {
  for (const f of faces) {
    if (f.state !== 'sent' || !f.key.startsWith('place:') || !f.chat || said.has(f.key)) continue;
    said.add(f.key);
    if (Math.abs(Date.now() - (f.at ?? 0)) > FRESH_MS) continue;
    const { chat, msgs = [] } = f;
    notifyAi({
      kind: 'place',
      chat,
      name: f.title ?? '',
      undo: msgs.length
        ? async () => {
            for (const id of msgs) await deleteWaForAll({ id, chat });
          }
        : undefined,
    });
  }
}

export const startPlaceAsk = (): (() => void) => onOutboxFaces(heard);
