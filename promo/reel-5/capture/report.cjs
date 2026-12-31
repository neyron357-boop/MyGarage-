// node report.cjs lines | stills [с,с] | frames <с-по> … — сам отчёт: рассказ приложения о дне и его кадры 1080×1920
const fs = require('fs'), path = require('path');
const { world, VOICE } = require('./world.cjs');
const BUILD = path.join(__dirname, '..', 'build'), what = process.argv[2] || 'lines';
(async () => {
  const o = await world(); const { page } = o;
  const info = await page.evaluate(async ({ voice }) => {
    const { dayStory } = await import('/src/services/dayVideo.ts');
    const { dubaiDate } = await import('/src/domain/dates.ts');
    const { fitWords, nameParts, spokenLines } = await import('/src/video/story.ts');
    const { reelOf, silent, loadFonts } = await import('/src/video/render.ts');
    const { askAi } = await import('/src/services/ai.ts');
    const { story } = await dayStory(dubaiDate());
    const asked = [...story.steps, ...story.steps.flatMap((x) => x.many?.parts ?? [])].filter((x) => x.facts);
    const { steps: words } = await askAi('day-video', { steps: asked.map((x) => x.facts) }, 'video', 9000);
    const of = (x) => words[asked.indexOf(x)];
    const s = { ...story, steps: story.steps.map((x) => nameParts(fitWords(x, of(x)), of)) };
    const lines = spokenLines(s); await loadFonts();
    const c = new OfflineAudioContext(1, 1, 48000);
    const { trimmed } = await import('/src/video/sound.ts');
    const clips = voice.length === lines.length ? await Promise.all(voice.map(async (v) => trimmed(await c.decodeAudioData(Uint8Array.from(atob(v), (ch) => ch.charCodeAt(0)).buffer)))) : silent(lines);
    window.__reel = await reelOf(s, clips);
    return { facts: asked.map((x) => x.facts), lines, titles: s.steps.map((x) => x.title), own: s.steps.map((x, i) => x.say === story.steps[i].say), total: window.__reel.total, scenes: window.__reel.scenes, voiced: voice.length === lines.length };
  }, { voice: o.voice });
  fs.mkdirSync(BUILD, { recursive: true });
  fs.writeFileSync(path.join(BUILD, 'report.json'), JSON.stringify(info, null, 1));
  console.log(info.lines.map((l, i) => `${info.scenes[i].at.toFixed(2)}+${(info.scenes[i].sayAt - info.scenes[i].at).toFixed(1)} ${info.own[i - 1] ? '(своё) ' : ''}${l}`).join('\n'), '\nвсего', info.total.toFixed(2), info.voiced ? 'с голосом' : 'без голоса');
  if (what === 'lines') console.log(info.facts.join('\n--\n'));
  const jpg = (t, q = 0.95) => page.evaluate(async ([t, q]) => {
    const { drawFrame, W, H } = await import('/src/video/draw.ts'); const r = window.__reel;
    const c = (window.__one ??= Object.assign(document.createElement('canvas'), { width: W, height: H }));
    drawFrame(c.getContext('2d'), r.story, r.scenes, r.total, t, r.pics); return c.toDataURL('image/jpeg', q).split(',')[1];
  }, [t, q]);
  if (what === 'stills') for (const t of process.argv[3] ? process.argv[3].split(',').map(Number) : info.scenes.map((s) => Math.min(s.at + s.dur - 0.3, s.landAt + 1.3))) fs.writeFileSync(path.join(BUILD, `still-${t.toFixed(1).padStart(5, '0')}.jpg`), Buffer.from(await jpg(t), 'base64'));
  if (what === 'frames') { const d = path.join(BUILD, 'report'); fs.mkdirSync(d, { recursive: true }); let n = 0;
    for (const r of process.argv.slice(3)) { const [a, b] = r.split('-').map(Number); for (let i = Math.round(a * 30); i <= Math.round(b * 30); i++, n++) fs.writeFileSync(path.join(d, String(i).padStart(5, '0') + '.jpg'), Buffer.from(await jpg(i / 30), 'base64')); } console.log('кадров', n); }
  if (o.errors.length) console.log('ошибки:', [...new Set(o.errors)].slice(0, 5));
  await o.browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
