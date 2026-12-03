import i18n from '../../i18n';
import { hapticsEnabled } from '../../ui/haptics';
import { uiSoundEnabled } from '../../ui/sound';
import type { DiagEnv, DiagFile } from './schema';

/*
 * The device a recording was made on — only what can be read for sure; what cannot is named in `unsupported`.
 * From the user agent only the kind of device, the engine and the OS number it reports (no full string).
 */

type Nav = Navigator & { standalone?: boolean };

export function buildInfo(): DiagFile['build'] {
  const commit = typeof __BUILD_COMMIT__ === 'string' && /^[0-9a-f]{7,12}$/.test(__BUILD_COMMIT__) ? __BUILD_COMMIT__ : null;
  const mode = import.meta.env.MODE === 'diag' ? 'test' : import.meta.env.DEV ? 'dev' : 'main';
  return { version: __APP_VERSION__, date: __BUILD_DATE__, commit, mode };
}

const r = (n: number) => Math.round(n * 10) / 10;

function displayMode(): DiagEnv['display'] {
  if (typeof matchMedia !== 'function') return 'unknown';
  for (const m of ['standalone', 'fullscreen', 'minimal-ui', 'browser'] as const) if (matchMedia(`(display-mode: ${m})`).matches) return m;
  return 'unknown';
}

function deviceOf(ua: string, touch: boolean): DiagEnv['device'] {
  if (/iPhone|iPod/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return 'other';
}

function engineOf(ua: string): DiagEnv['engine'] {
  if (/AppleWebKit/.test(ua) && !/Chrome|Chromium|Edg\//.test(ua)) return 'webkit';
  if (/Chrome|Chromium|Edg\//.test(ua)) return 'blink';
  if (/Gecko\//.test(ua)) return 'gecko';
  return 'other';
}

function osOf(ua: string): string | null {
  const m = /(?:iPhone OS|CPU OS|Mac OS X|Android) (\d{1,3}(?:[._]\d{1,3}){0,2})/.exec(ua);
  return m ? m[1].replace(/_/g, '.') : null;
}

/** env(safe-area-inset-*) read once through a probe: zero everywhere is the same as "not supported" — told as null. */
function safeArea(): DiagEnv['safeArea'] {
  if (typeof CSS === 'undefined' || !CSS.supports?.('padding-top: env(safe-area-inset-top)')) return null;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const out = { top: r(parseFloat(cs.paddingTop) || 0), right: r(parseFloat(cs.paddingRight) || 0), bottom: r(parseFloat(cs.paddingBottom) || 0), left: r(parseFloat(cs.paddingLeft) || 0) };
  probe.remove();
  return out;
}

export function envInfo(): DiagEnv {
  const nav = navigator as Nav;
  const ua = navigator.userAgent || '';
  const touch = (navigator.maxTouchPoints || 0) > 1;
  const unsupported: string[] = ['keyboardHeight'];
  const vv = window.visualViewport;
  if (!vv) unsupported.push('visualViewport');
  const standalone = typeof nav.standalone === 'boolean' ? nav.standalone : null;
  if (standalone === null) unsupported.push('navigator.standalone');
  const display = displayMode();
  if (display === 'unknown') unsupported.push('display-mode');
  const orientation = screen.orientation?.type ?? (typeof matchMedia === 'function' ? (matchMedia('(orientation: portrait)').matches ? 'portrait' : 'landscape') : null);
  if (!screen.orientation) unsupported.push('screen.orientation');
  const safe = safeArea();
  if (!safe) unsupported.push('safeArea');
  let files = false;
  try {
    files = typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File(['{}'], 'diag.json', { type: 'application/json' })] });
  } catch {
    files = false;
  }
  if (!files) unsupported.push('webShareFiles');
  if (!buildInfo().commit) unsupported.push('buildCommit');
  return {
    startedAt: new Date().toISOString(),
    display,
    navigatorStandalone: standalone,
    secure: window.isSecureContext === true,
    device: deviceOf(ua, touch),
    engine: engineOf(ua),
    osReported: osOf(ua),
    screen: { w: screen.width, h: screen.height, dpr: r(window.devicePixelRatio || 1), orientation },
    window: { iw: window.innerWidth, ih: window.innerHeight, cw: document.documentElement.clientWidth, ch: document.documentElement.clientHeight },
    visualViewport: vv ? { w: r(vv.width), h: r(vv.height), top: r(vv.offsetTop), scale: Math.round(vv.scale * 1000) / 1000 } : null,
    safeArea: safe,
    share: { files },
    unsupported,
    prefs: prefsInfo(),
    touchPoints: navigator.maxTouchPoints || 0,
  };
}

const media = (q: string) => typeof matchMedia === 'function' && matchMedia(q).matches;

/** The system's text size on an Apple device: the body text style's size (17 px — the usual). Elsewhere null. */
function textPx(): number | null {
  if (typeof CSS === 'undefined' || !CSS.supports?.('font', '-apple-system-body')) return null;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;font:-apple-system-body';
  document.body.appendChild(probe);
  const px = parseFloat(getComputedStyle(probe).fontSize);
  probe.remove();
  return Number.isFinite(px) ? r(px) : null;
}

/** v2: what changes how the app feels for this person — the system's settings and the app's own on this device. */
export function prefsInfo(): NonNullable<DiagEnv['prefs']> {
  const lang = i18n.language?.startsWith('en') ? 'en' : i18n.language?.startsWith('ru') ? 'ru' : 'other';
  return {
    reducedMotion: media('(prefers-reduced-motion: reduce)'),
    reducedTransparency: media('(prefers-reduced-transparency: reduce)'),
    moreContrast: media('(prefers-contrast: more)'),
    dark: document.documentElement.getAttribute('data-mantine-color-scheme') === 'dark',
    textPx: textPx(),
    haptics: hapticsEnabled(),
    uiSounds: uiSoundEnabled(),
    lang,
  };
}

/** Opened from the home screen (an installed app) or in Safari — for the settings section to say. */
export function openedAsApp(): boolean | null {
  const nav = navigator as Nav;
  if (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) return true;
  if (typeof nav.standalone === 'boolean') return nav.standalone;
  return typeof matchMedia === 'function' ? false : null;
}
