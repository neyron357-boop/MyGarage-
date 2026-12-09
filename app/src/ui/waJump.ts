/*
 * v1.64: a chat opened at one of its messages (a thing to do — the message it came from): the message is left here before the
 * chat's screen is opened, and the chat (features/whatsapp/ChatThread.tsx) takes it once it is drawn — its older messages read
 * until it is there, then it is gone to and lit, as a match of the chat's search.
 */
export interface WaJump {
  chat: string;
  id: string;
  t: number;
}

let pending: (WaJump & { at: number }) | undefined;

/** The message to go to when its chat opens next (a few seconds — not a chat opened much later). */
export function jumpWhenOpen(j: WaJump): void {
  pending = { ...j, at: Date.now() };
}

/** The message left for this chat — taken once. */
export function takeJump(chat: string): WaJump | undefined {
  if (!pending || pending.chat !== chat || Date.now() - pending.at > 15_000) return undefined;
  const { at: _at, ...j } = pending;
  pending = undefined;
  return j;
}
