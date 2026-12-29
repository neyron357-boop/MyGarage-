import { h } from '../client/dom';
import { t } from './strings';
import { button, ico, round } from './ui';
import { clock, voiceType } from './util';

/* A recording he makes: seen while it goes on (red, with its time), heard again before it is sent, thrown away by a tap. */

const MOST = 180;
const apple = () => /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && !/Chrome|Chromium|Edg/.test(navigator.userAgent);

export interface Voice {
  el: HTMLElement;
  blob: () => Blob | undefined;
  /** The page or the sheet is left: the microphone is let go. */
  stop: () => void;
}
export function recorder(onchange: () => void): Voice {
  let blob: Blob | undefined;
  let rec: MediaRecorder | undefined;
  let stream: MediaStream | undefined;
  let tick = 0;
  let left = false;
  const el = h('div', { class: 'voice' });

  const free = () => {
    clearInterval(tick);
    stream?.getTracks().forEach((x) => x.stop());
    stream = undefined;
  };
  const idle = (wrong?: string) =>
    el.replaceChildren(
      h('button', { type: 'button', class: 'rec', 'data-rec': 'start', onclick: () => void start() }, ico('mic', 28), h('span', null, t('record'))),
      h('p', { class: wrong ? 'hint bad' : 'hint', role: wrong ? 'alert' : undefined }, wrong ?? t('recordNote')),
    );
  const heard = () => {
    el.replaceChildren(
      h('div', { class: 'heard' }, h('audio', { controls: true, src: URL.createObjectURL(blob!), 'aria-label': t('listen') }), round('refresh', t('recordAgain'), () => {
        blob = undefined;
        idle();
        onchange();
      })),
      h('p', { class: 'hint' }, t('recordNote')),
    );
  };
  async function start() {
    if (rec) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return idle(t('noMic'));
    let s: MediaStream;
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return idle(t('noMic'));
    }
    if (left) return s.getTracks().forEach((x) => x.stop());
    stream = s;
    const type = voiceType((x) => MediaRecorder.isTypeSupported(x), apple());
    const parts: Blob[] = [];
    rec = new MediaRecorder(s, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32_000 });
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    rec.onstop = () => {
      free();
      const mime = (rec?.mimeType || type || 'audio/webm').split(';')[0];
      rec = undefined;
      if (left) return;
      blob = new Blob(parts, { type: mime });
      if (blob.size < 200) {
        blob = undefined;
        idle(t('noSound'));
      } else heard();
      onchange();
    };
    const from = Date.now();
    const time = h('b', { dir: 'ltr' }, '0:00');
    tick = window.setInterval(() => {
      const sec = (Date.now() - from) / 1000;
      time.textContent = clock(sec);
      if (sec >= MOST) rec?.stop();
    }, 250);
    el.replaceChildren(
      h('div', { class: 'live', role: 'status' }, h('i', { 'aria-hidden': 'true' }), h('span', null, t('recording')), time),
      button('danger', 'stop', t('stop'), () => rec?.state === 'recording' && rec.stop(), { 'data-rec': 'stop' }),
    );
    rec.start();
    onchange();
  }
  idle();
  return {
    el,
    blob: () => blob,
    stop: () => {
      left = true;
      if (rec?.state === 'recording') rec.stop();
      else free();
    },
  };
}
