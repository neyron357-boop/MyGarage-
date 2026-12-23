import { useEffect, useState } from 'react';
import { sideOf } from '../sums';
import { asTold } from '../tell';
import { installed, isAndroid, isIos } from './link';
import { setLang, useLive } from './live';
import { Bar, Card, Cell, Head, Pic, Scroll, Sign, Tile, useMoney, type Route } from './parts';
import { pushState, setMode, turnOn, type PushState } from './push';
import { useNav } from './stack';

/* Notifications, the language (v1.109; v1.112). */
export function Settings() {
  const { head, all, lang, t } = useMoney();
  const nav = useNav<Route>();
  const me = useLive((s) => s.me);
  const [state, setState] = useState<PushState>(pushState);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(false);
  useEffect(() => setState(pushState()), [me]);
  const on = async () => {
    // (the permission is asked in the tap itself: nothing before it)
    const said = turnOn();
    setBusy(true);
    setBad(false);
    setBad((await said) === 'failed');
    setState(pushState());
    setBusy(false);
  };
  const mode = me?.mode ?? 'all';
  const put = (m: 'all' | 'day' | 'off') => setMode(m).then(() => setBad(false), () => setBad(true));
  const modes = [
    { v: 'all', k: t.modeAll, sub: t.modeAllSay },
    { v: 'day', k: t.modeDay, sub: t.modeDaySay },
    { v: 'off', k: t.modeOff, sub: undefined },
  ] as const;
  // What it looks like — of his own last operation.
  const last = all.find((o) => sideOf(o) === 'in' || sideOf(o) === 'out');
  const said = last && asTold(last, head.cats, lang, last.d);
  const tick = <span className="on">{Sign.check}</span>;
  return (
    <>
      <Bar title={t.settings} />
      <Scroll>
        <Head>{t.notifications}</Head>
        {state === 'on' ? (
          <div className="card rows" role="radiogroup" aria-label={t.notifications}>
            {modes.map((x) => (
              <button key={x.v} className="cell" role="radio" aria-checked={mode === x.v} onClick={() => void put(x.v)} data-mode={x.v}>
                <span className="l">
                  <b>{x.k}</b>
                  {x.sub && <i>{x.sub}</i>}
                </span>
                {mode === x.v && <span className="r">{tick}</span>}
              </button>
            ))}
          </div>
        ) : (
          <Card className="ask">
            <p>{state === 'can' ? t.askShort : state === 'install' ? t.onlyApp : state === 'denied' ? (isAndroid() ? t.deniedAndroid : t.denied) : t.noPush}</p>
            {last && (state === 'can' || state === 'install') && (
              <div className="push" aria-hidden>
                <span className="appicon">{Sign.app}</span>
                <span className="c">
                  <b>
                    {said!.title}
                    <em>{last.t}</em>
                  </b>
                  <p>{said!.body}</p>
                </span>
              </div>
            )}
            {state === 'can' && (
              <button className="main" onClick={() => void on()} disabled={busy} data-turn-on>
                {t.turnOn}
              </button>
            )}
            {state === 'install' && (
              <button className="main" onClick={() => nav.open({ p: 'begin' }, { rise: true })}>
                {t.putOn}
              </button>
            )}
          </Card>
        )}
        {bad && <p className="note late">{t.failed}</p>}
        <Head>{t.language}</Head>
        <div className="card rows" role="radiogroup" aria-label={t.language}>
          {(['en', 'ru'] as const).map((l) => (
            <button key={l} className="cell" role="radio" aria-checked={lang === l} onClick={() => setLang(l)} data-lang={l}>
              <span className="l">
                <b>{l === 'en' ? 'English' : 'Русский'}</b>
              </span>
              {lang === l && <span className="r">{tick}</span>}
            </button>
          ))}
        </div>
        {!installed() && state !== 'install' && (isIos() || isAndroid()) && (
          <Card className="rows">
            <Cell pic={<Tile n="phone" />} k={t.putOn} open={() => nav.open({ p: 'begin' }, { rise: true })} />
          </Card>
        )}
        <p className="note">
          <Pic n="shield" /> {t.only}
        </p>
      </Scroll>
    </>
  );
}
