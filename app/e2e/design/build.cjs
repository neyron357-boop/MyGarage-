/* raw/*.json → out/project/*.dc.html. MODE=tokens (default) | light | dark (plain values, for the check). */
const fs = require('fs');
const path = require('path');
const HERE = __dirname;
const RAW = process.env.RAW || path.join(HERE, 'raw');
const tokensFile = path.join(HERE, 'tokens-map.json');
const unC = (v) => v.replace(/&amp;/g, '&');
function resolver(mode, where, stats, scope) {
  const T = mode === 'tokens' && fs.existsSync(tokensFile) ? JSON.parse(fs.readFileSync(tokensFile, 'utf8')) : null;
  const color = (a, b, ctx) => {
    if (!T) return mode === 'dark' ? b : a;
    let hit;
    for (const w of scope ? [scope, where] : [where]) hit ??= T.color[`${w}|${a}|${b}|${ctx}`] ?? T.color[`${w}|${a}|${b}`];
    if (hit) return `var(--${hit})`;
    if (a === b) return /^#[0-9a-f]{6}00$/.test(a) ? 'transparent' : a;
    const k = `${a}|${b}`;
    if (stats) { const s = stats.get(k) || { n: 0, ctx: {}, where: {}, in: new Set() }; s.n++; s.ctx[ctx] = (s.ctx[ctx] || 0) + 1; s.where[where] = 1; s.in.add(stats.now); stats.set(k, s); }
    return `light-dark(${a}, ${b})`;
  };
  /* A shadow of one shape in both themes takes its colours one by one; of two shapes — a token of its own. */
  const HEX = /#[0-9a-f]{6}(?:[0-9a-f]{2})?/g;
  const shadow = (a, b) => {
    if (!T) return mode === 'dark' ? b : a;
    const hit = T.shadow[`${a}|${b}`];
    if (hit) return `var(--${hit})`;
    if (a === b) return a;
    if (a.replace(HEX, '§') === b.replace(HEX, '§')) { const d = b.match(HEX); let i = 0; return a.replace(HEX, (c) => color(c, d[i++], 'line')); }
    const k = `SHADOW ${a}|${b}`;
    if (stats) { const s = stats.get(k) || { n: 0, ctx: {}, where: {}, in: new Set() }; s.n++; s.where[where] = 1; s.in.add(stats.now); stats.set(k, s); }
    return a;
  };
  return (s) => s.replace(/@@C\{([^|}]*)\|([^|}]*)\|(\w+)\}@@/g, (_, a, b, c) => color(a, b, c)).replace(/@@S\{([^|}]*)\|([^|}]*)\}@@/g, (_, a, b) => shadow(a, b));
}
/** One artboard's file. assetUrl(key, ext) → what stands in src. */
function page(raw, { mode = 'tokens', assetUrl, head = '', stats, theme = 'light', tweak = true, reset } = {}) {
  const R = resolver(mode, raw.where, stats, /^(owner|client)-/.exec(raw.name || '')?.[1]);
  const ext = new Map(raw.assets.map((a) => [a.key, a.ext]));
  const A = (s) => s.replace(/@@A\{(\w+)\}@@/g, (_, k) => assetUrl(k, ext.get(k)));
  const rules = raw.rules.map(([n, body]) => {
    if (body.startsWith('::')) return `.${n}${body}`;
    const [a, b] = body.split('@@DARK@@');
    return `.${n}{${a}}` + (b ? `\n[data-theme$="dark"] .${n}, .${n}[data-theme$="dark"]{${b}}` : '');
  }).map((x) => A(R(x))).join('\n');
  // the newest Chrome computes flex-start as flow-start, a word other browsers do not know yet
  let html = A(R(raw.html)).replace(/\bflow-(start|end)\b/g, 'flex-$1');
  // empty words between blocks are nothing
  const T = mode === 'tokens' ? JSON.parse(fs.readFileSync(tokensFile, 'utf8')) : null;
  let rootStyle = R(raw.style);
  if (T) {
    const f = (s) => {
      for (const [k, v] of Object.entries(T.family)) s = s.split(k).join(v);
      return s.replace(/border-radius: ([^;"]+)/g, (m, v) => (T.radius[raw.where][v] ? `border-radius: var(--${T.radius[raw.where][v]})` : m));
    };
    html = f(html);
    rootStyle = f(rootStyle);
  }
  const own = `position: relative; width: ${raw.w}px; height: ${raw.h}px; overflow: hidden; transform: translateZ(0)`;
  const rs = rootStyle.split('; ').filter((x) => !/^(position|width|height|min-height|max-height|min-width|overflow|transform|margin|padding|display|overflow-x|overflow-y):/.test(x)).join('; ');
  const themeAttr = mode === 'tokens' && tweak ? '{{theme}}' : theme;
  const props = { ...(tweak ? { theme: { editor: 'enum', options: raw.where === 'phone' ? ['light', 'dark'] : ['pc-light', 'pc-dark'], default: raw.where === 'phone' ? 'light' : 'pc-light', section: 'Тема' } } : {}), $preview: { width: raw.w, height: raw.h } };
  const escT = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>${escT(raw.title)}</title>
<script src="./support.js"></script>
${head}</head>
<body>
<x-dc>
<helmet>
<style>
body{margin:0}
[data-theme$="light"]{color-scheme:light}
[data-theme$="dark"]{color-scheme:dark}
${reset || raw.reset}
${rules}
</style>
</helmet>
<div data-theme="${themeAttr}" style="${own}; ${rs.replace(/"/g, '&quot;')}">${html}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='${JSON.stringify(props).replace(/&/g, '&amp;').replace(/'/g, '&#39;')}'>
class Component extends DCLogic {
renderVals() {
return { ${tweak ? `theme: this.props.theme ?? '${raw.where === 'phone' ? 'light' : 'pc-light'}'` : ''} };
}
}
</script>
</body>
</html>
`;
}
module.exports = { page, resolver, RAW, HERE };
