import { useEffect, useRef, useState, type ReactNode } from 'react';
import { asTold } from '../tell';
import type { FeedHead, FeedOp } from '../types';
import type { OwnerLang } from '../words';
import { installed, iosVersion, isAndroid, isIos, keyIn } from './link';
import { pasteKey, setLang } from './live';
import { AppIcon, Push, Sign } from './parts';
import { turnOn } from './push';
import type { Text } from './text';

/*
 * The first minutes of the owner's app (v1.109): the link opened in a browser — how to put it on the Home Screen, for this very phone; the
 * app opened from there — one question, about the notifications. Then the money, always.
 */

/** Chrome's own «install», when it gives one. */
interface Installer extends Event {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: string }>;
}
let installer: Installer | undefined;
const waiting = new Set<() => void>();
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installer = e as Installer;
  for (const fn of waiting) fn();
});

const Step = ({ sign, name, say }: { sign: ReactNode; name: string; say?: string }) => (
  <li className="step">
    <span className="g">{sign}</span>
    <span>
      <b>{name}</b>
      {say && <i>{say}</i>}
    </span>
  </li>
);

export function Langs({ lang }: { lang: OwnerLang }) {
  return (
    <button className="lang" onClick={() => setLang(lang === 'en' ? 'ru' : 'en')} lang={lang === 'en' ? 'ru' : 'en'} data-lang-other>
      {lang === 'en' ? 'Русский' : 'English'}
    </button>
  );
}

/** Its link, as he opened it. */
const linkNow = () => `${location.origin}${location.pathname}${location.hash}`;
/** An iPhone's browser that is not Safari (an app's own window among them): the Home Screen is reached from Safari. */
const notSafari = () => isIos() && (!/Safari\//.test(navigator.userAgent) || /CriOS|FxiOS|EdgiOS|OPT\/|OPiOS|GSA\/|YaBrowser|DuckDuckGo/.test(navigator.userAgent));

export function Begin({ t, lang, onLook }: { t: Text; lang: OwnerLang; onLook: () => void }) {
  const [, again] = useState(0);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const fn = () => again((n) => n + 1);
    waiting.add(fn);
    return () => void waiting.delete(fn);
  }, []);
  // Put on the Home Screen while this page is open (Android): the app is there now.
  const v = iosVersion();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(linkNow());
    } catch {
      const a = document.createElement('textarea');
      a.value = linkNow();
      document.body.append(a);
      a.select();
      document.execCommand('copy');
      a.remove();
    }
    setCopied(true);
  };
  const steps = isIos() ? (
    <>
      {v >= 27 ? <Step sign={Sign.menu} name={t.stepMenu27} say={t.stepMenuSay} /> : v >= 26 ? <Step sign={Sign.dots} name={t.stepMenu} say={t.stepMenuSay} /> : null}
      <Step sign={Sign.share} name={t.stepShare} say={t.stepShareSay} />
      <Step sign={Sign.add} name={t.stepAdd} say={t.stepAddSay} />
      <Step sign={<AppIcon />} name={t.stepOpen} say={t.stepOpenSay} />
    </>
  ) : (
    <>
      <Step sign={Sign.dotsUp} name={t.stepDots} say={t.stepDotsSay} />
      <Step sign={Sign.add} name={t.stepInstall} say={t.stepInstallSay} />
      <Step sign={<AppIcon />} name={t.stepOpen} say={t.stepOpenSay} />
    </>
  );
  const elsewhere = notSafari();
  return (
    <div className="intro" data-begin>
      <div className="scroll">
        <div className="top">
          <AppIcon />
          <Langs lang={lang} />
        </div>
        <h1>{t.beginTitle}</h1>
        <p>{t.beginSay}</p>
        {elsewhere ? (
          <div className="card notecard">
            <b>{t.inSafari}</b>
            <p>{t.inSafariSay}</p>
          </div>
        ) : (
          !(isAndroid() && installer) && <ol className="steps">{steps}</ol>
        )}
      </div>
      <div className="foot">
        {elsewhere && (
          <button className="main" onClick={() => void copy()}>
            {copied ? t.copied : t.copyLink}
          </button>
        )}
        {!isIos() && installer && (
          <button
            className="main"
            onClick={() => {
              const it = installer!;
              void it.prompt();
              void it.userChoice.finally(() => {
                installer = undefined;
                again((n) => n + 1);
              });
            }}
            data-install
          >
            {t.install}
          </button>
        )}
        <button className="quiet" onClick={onLook} data-look>
          {t.look}
        </button>
      </div>
    </div>
  );
}

/** Money that came, money that went (invented) — said by the very words a notification is. */
const CATS: FeedHead['cats'] = { parts: { en: 'Spare parts', ru: 'Запчасти' }, fuel: { en: 'Fuel', ru: 'Топливо' } };
const DAY = '2026-12-01';
const SHOWN: FeedOp[] = [
  { k: '1', d: DAY, t: '16:40', at: DAY, dir: 'in', kind: 'customer', way: 'cash', f: 152_250, who: 'Desert Line Transport', job: { n: 1, car: 'Hyundai H-1' } },
  { k: '2', d: DAY, t: '17:05', at: DAY, dir: 'out', kind: 'expense', way: 'card', f: 57_960, cat: 'parts', lines: [['ALTERNATOR', 1]], job: { n: 2, car: 'Honda Accord' } },
  { k: '3', d: DAY, t: '17:30', at: DAY, dir: 'out', kind: 'expense', way: 'cash', f: 12_000, cat: 'fuel' },
];
/** What a notification looks like. */
export const Examples = ({ lang }: { lang: OwnerLang }) => (
  <div className="pushes" aria-hidden>
    {SHOWN.map((o) => (
      <Push key={o.k} {...asTold(o, CATS, lang, DAY)} when={o.t!} />
    ))}
  </div>
);

/** The app opened from the Home Screen for the first time. */
export function AskPush({ t, lang, onDone }: { t: Text; lang: OwnerLang; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(false);
  return (
    <div className="intro" data-ask>
      <div className="scroll">
        <div className="top end">
          <Langs lang={lang} />
        </div>
        <h1>{t.askTitle}</h1>
        <p>{t.askSay}</p>
        <Examples lang={lang} />
        {bad && <p className="late">{t.failed}</p>}
      </div>
      <div className="foot">
        <button
          className="main"
          disabled={busy}
          onClick={() => {
            // (the permission is asked in the tap itself: nothing before it)
            const said = turnOn();
            setBusy(true);
            setBad(false);
            void said.then((r) => {
              setBusy(false);
              if (r === 'failed') setBad(true);
              else onDone();
            });
          }}
          data-turn-on
        >
          {t.turnOn}
        </button>
        <button className="quiet" onClick={onDone} data-not-now>
          {t.notNow}
        </button>
      </div>
    </div>
  );
}

/** No key: the link is pasted — the one way in when the phone lost it. */
export function Paste({ t, lang, wrong }: { t: Text; lang: OwnerLang; wrong?: 'unknown' | 'off' }) {
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const [hold, setHold] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const put = (s: string) => {
    const key = keyIn(s);
    if (!key) return setBad(!!s.trim());
    void pasteKey(key);
  };
  return (
    <div className="intro" data-paste>
      <div className="scroll">
        <div className="top">
          <AppIcon />
          <Langs lang={lang} />
        </div>
        <h1>{wrong === 'off' ? t.isOff : wrong ? t.unknown : t.noLink}</h1>
        <p>{wrong === 'off' ? t.isOffSay : wrong ? t.unknownSay : t.noLinkSay}</p>
        <label className="field">
          <input
            ref={field}
            type="url"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder={t.pasteField}
            aria-label={t.pasteField}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setBad(false);
              // Pasted whole — opened at once.
              if (e.target.value.length - text.length > 15) put(e.target.value);
            }}
            onKeyDown={(e) => e.key === 'Enter' && put(text)}
          />
        </label>
        {bad ? <p className="late">{t.pasteBad}</p> : hold && !text && <p>{t.pasteHold}</p>}
      </div>
      <div className="foot">
        <button
          className="main"
          onClick={() => {
            if (text) return put(text);
            // (the phone does not give what was copied: he pastes it himself)
            const byHand = () => {
              setHold(true);
              field.current?.focus();
            };
            if (!navigator.clipboard?.readText) return byHand();
            navigator.clipboard.readText().then((s) => (s.trim() ? (setText(s), put(s)) : byHand()), byHand);
          }}
        >
          {t.paste}
        </button>
      </div>
    </div>
  );
}

/** First of all in a phone's browser: put it on the Home Screen. */
export const beginFirst = () => !installed() && (isIos() || isAndroid());
