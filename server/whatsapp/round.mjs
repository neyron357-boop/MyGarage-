/*
 * A circle sent as WhatsApp's own round video message («кружочек», #83; 20/12, the owner: «пересылка кружков должна пересылаться
 * на ватсап также как кружки, у ватсапа есть способ отправки видеокружков»). No dependencies: the page's side is plain functions
 * the bridge runs in WhatsApp Web (`pupPage.evaluate`), tested here with a played page (server/test/waRound.test.mjs).
 *
 * What did not work (v1.97, seen 20/12 on the bridge's page): the message told «ptv» over a file prepared and uploaded as a video
 * — WhatsApp made the message from the prepared file's own type, and it went out a plain video (type «video», typeOnInit «video»;
 * the one circle on the page, recorded on the phone, has its prepared file «ptv», a square). A circle's file goes up as a video
 * (the same keys and the same path), so the library's own preparing (`window.WWebJS.processMediaData`) is wrapped: the file the
 * bridge named for it, once uploaded, is told «ptv» before the message is made of it. Only that file, only once; any other file
 * passes through untouched.
 */

/** The name a circle's file is sent under: how the page knows it (no one sees a video message's file name). */
export const roundName = (hex) => `circle-${hex}.mp4`;

/**
 * Run in the page: makes the wrap (once per page — the library's functions are put on the page again when it loads) and marks
 * `name` as a circle. `false` — the library's preparing is not there (the bridge sends it as a video).
 */
export const PAGE_ROUND = (name) => {
  const W = window.WWebJS;
  if (!W || typeof W.processMediaData !== 'function') return false;
  if (!W.processMediaData.__mgRound) {
    const plain = W.processMediaData;
    const wrapped = async function (info, ...rest) {
      const prepared = await plain.call(this, info, ...rest);
      const rounds = window.__mgRounds;
      const name = info && info.filename;
      if (rounds && rounds.get(name) === 'wanted' && prepared && prepared.type === 'video') {
        if (typeof prepared.set === 'function') prepared.set({ type: 'ptv' });
        else prepared.type = 'ptv';
        rounds.set(name, prepared.type === 'ptv' ? 'made' : 'refused');
      }
      return prepared;
    };
    wrapped.__mgRound = true;
    W.processMediaData = wrapped;
  }
  if (!window.__mgRounds) window.__mgRounds = new Map();
  window.__mgRounds.set(name, 'wanted');
  return true;
};

/** Run in the page after the send: what became of `name` (made · refused · wanted — never prepared), forgotten. */
export const PAGE_ROUND_DONE = (name) => {
  const said = window.__mgRounds?.get(name) ?? 'none';
  window.__mgRounds?.delete(name);
  return said;
};
