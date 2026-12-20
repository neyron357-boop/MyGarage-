import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { PAGE_ROUND, PAGE_ROUND_DONE, roundName } from '../whatsapp/round.mjs';

/*
 * 20/12 (the owner: «пересылка кружков должна пересылаться на ватсап также как кружки»): a circle's file prepared as WhatsApp's own
 * round video («ptv»). WhatsApp Web played: the library's preparing gives a made-up model of the prepared file, as WhatsApp's own
 * does — its type behind `set` (the library spreads that model into the message: its hidden `__x_type` is what the message gets).
 */

/** A prepared file as WhatsApp Web's model of it: the type in a hidden field, changed by `set`. */
function prepared(type) {
  const m = { __x_type: type, size: 1000 };
  Object.defineProperty(m, 'type', { get: () => m.__x_type, enumerable: false });
  m.set = (o) => {
    if (o.type) m.__x_type = o.type;
  };
  return m;
}

function playPage() {
  const calls = [];
  globalThis.window = {
    WWebJS: {
      processMediaData: async (info, opts) => {
        calls.push({ name: info.filename, opts });
        return prepared(/^video\//.test(info.mimetype) ? 'video' : 'image');
      },
    },
  };
  return calls;
}

afterEach(() => {
  delete globalThis.window;
});

describe('a circle as WhatsApp’s round video (round.mjs)', () => {
  it('the named file, once uploaded, is prepared as «ptv» — its hidden type too, what the message is made of', async () => {
    const calls = playPage();
    const name = roundName('a1b2');
    assert.equal(name, 'circle-a1b2.mp4');
    assert.equal(PAGE_ROUND(name), true);
    const p = await window.WWebJS.processMediaData({ filename: name, mimetype: 'video/mp4' }, { forceVoice: false });
    assert.equal(p.type, 'ptv');
    assert.equal({ ...p }.__x_type, 'ptv');
    // the library's own preparing ran as it is, with its own options
    assert.deepEqual(calls, [{ name, opts: { forceVoice: false } }]);
    assert.equal(PAGE_ROUND_DONE(name), 'made');
    assert.equal(PAGE_ROUND_DONE(name), 'none');
  });

  it('only that file and only once: another video, a photo, the same name again — untouched', async () => {
    playPage();
    PAGE_ROUND('circle-1.mp4');
    assert.equal((await window.WWebJS.processMediaData({ filename: 'video.mp4', mimetype: 'video/mp4' })).type, 'video');
    assert.equal((await window.WWebJS.processMediaData({ filename: 'photo.jpg', mimetype: 'image/jpeg' })).type, 'image');
    assert.equal((await window.WWebJS.processMediaData({ filename: 'circle-1.mp4', mimetype: 'video/mp4' })).type, 'ptv');
    assert.equal((await window.WWebJS.processMediaData({ filename: 'circle-1.mp4', mimetype: 'video/mp4' })).type, 'video');
    PAGE_ROUND_DONE('circle-1.mp4');
    // gone from the list: a file of that name later is a video
    assert.equal((await window.WWebJS.processMediaData({ filename: 'circle-1.mp4', mimetype: 'video/mp4' })).type, 'video');
  });

  it('wrapped once however many circles go; a file never prepared — said so', async () => {
    playPage();
    PAGE_ROUND('circle-a.mp4');
    const wrapped = window.WWebJS.processMediaData;
    PAGE_ROUND('circle-b.mp4');
    assert.equal(window.WWebJS.processMediaData, wrapped);
    assert.equal((await window.WWebJS.processMediaData({ filename: 'circle-b.mp4', mimetype: 'video/mp4' })).type, 'ptv');
    assert.equal(PAGE_ROUND_DONE('circle-a.mp4'), 'wanted');
    assert.equal(PAGE_ROUND_DONE('circle-b.mp4'), 'made');
  });

  it('the page loaded again (the library put on it anew) — wrapped again', async () => {
    playPage();
    PAGE_ROUND('circle-a.mp4');
    PAGE_ROUND_DONE('circle-a.mp4');
    playPage();
    PAGE_ROUND('circle-c.mp4');
    assert.equal((await window.WWebJS.processMediaData({ filename: 'circle-c.mp4', mimetype: 'video/mp4' })).type, 'ptv');
  });

  it('no library on the page — false: the bridge sends it as a video', () => {
    globalThis.window = {};
    assert.equal(PAGE_ROUND('circle-x.mp4'), false);
  });
});
