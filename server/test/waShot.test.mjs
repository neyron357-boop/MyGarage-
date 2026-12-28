import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findBrowser } from '../whatsapp/browser.mjs';
import { createShooter, SHOT } from '../whatsapp/shot.mjs';

/*
 * A chat's screenshot (v1.131, №153): on a page laid out as WhatsApp Web's (28/12/2026: the list and the chat side by side, each moved
 * by a transform, drawers over them) in this computer's own Chrome. Skipped where there is none, or the bridge is not installed.
 */
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'whatsapp');
const installed = fs.existsSync(path.join(dir, 'node_modules', 'puppeteer-core', 'package.json'));
const chrome = findBrowser();

const within = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what}: late`)), ms).unref())]);
const A = '971500000011@c.us';
const B = '971500000012@c.us';
const idOf = (chat, n) => `${n % 3 ? 'false' : 'true'}_${chat}_KEY${chat.slice(10, 12)}x${n}`;

const PAGE = `<!doctype html><html><body style="margin:0;font:15px sans-serif">
<div id="app" style="position:absolute;inset:0"><div style="height:100%"><div style="position:relative;height:100%">
<span></span><div data-testid="wa-web-main-screen" style="height:100%"><div style="position:relative;display:flex;height:100%;overflow:hidden">
<header style="flex:0 0 64px;background:#333"></header>
<div style="position:absolute;inset:0;pointer-events:none;z-index:300;background:rgba(255,0,0,.4)" id="drawer"></div>
<div style="flex:0 0 45%;transform:translateX(0);background:#f00" id="side">list</div>
<div style="flex:1 1 auto;transform:translateX(0);position:relative;overflow:hidden" id="pane"></div>
</div></div></div></div></div>
<script>
const idOf=(chat,n)=>(n%3?'false':'true')+'_'+chat+'_KEY'+chat.slice(10,12)+'x'+n;
window.__seen=[];window.__opened=[];window.__drawn=0;
const mk=(id)=>({id:{_serialized:id},unreadCount:2,msgs:{msgLoadState:{noEarlierMsgs:false},getModelsArray:()=>Object.values(msgs).filter(m=>m.id.remote===id)}});
const chats=Object.fromEntries(['${A}','${B}'].map(x=>[x,mk(x)]));
let from=30;
const draw=(chat,a,b)=>{const p=document.getElementById('pane');p.innerHTML='<div id="main" style="position:relative;display:flex;flex-direction:column;height:100%;background:#0a0"><header style="flex:0 0 60px;background:#fff">Name</header><div class="box" style="flex:1 1 0;overflow-y:auto"><div class="rows"></div></div><footer style="flex:0 0 60px;background:#eee"></footer></div>';
 from=a;const rows=p.querySelector('.rows');const add=(n)=>{const d=document.createElement('div');d.dataset.id=idOf(chat.id._serialized,n);d.style.cssText='height:100px;box-sizing:border-box;border:1px solid #000';d.textContent='m'+n;return d};
 for(let n=a;n<b;n++)rows.append(add(n));
 const box=p.querySelector('.box');box.scrollTop=1e9;
 box.addEventListener('scroll',()=>{if(box.scrollTop<5&&from>0){const h=box.scrollHeight;const to=from;from=Math.max(0,from-10);for(let n=to-1;n>=from;n--)rows.prepend(add(n));if(!from)chat.msgs.msgLoadState.noEarlierMsgs=true;box.scrollTop+=box.scrollHeight-h;}});
 // WhatsApp Web's own «read», as a chat is opened
 mods.WAWebUpdateUnreadChatAction.sendSeen({chat});mods.WAWebUpdateUnreadChatAction.sendSeenDebounced(chat);};
const msgs={};for(const c in chats)for(let n=0;n<60;n++)msgs[idOf(c,n)]={n,id:{_serialized:idOf(c,n),remote:c}};
const mods={
 WAWebCollections:{Chat:{get:(x)=>chats[x]},Msg:{get:(x)=>msgs[x],getMessagesById:async()=>({messages:[]})}},
 WAWebChatMessageSearch:{getSearchContext:({chat,msgKey})=>({msg:msgs[msgKey._serialized],highlightMsg:true})},
 WAWebUpdateUnreadChatAction:{sendSeen:async(a)=>{window.__seen.push(a.chat.id._serialized)},sendSeenDebounced:(a)=>{window.__seen.push(a.id._serialized)}},
 WAWebCmd:{Cmd:{openChatBottom:async({chat})=>{window.__opened.push('end');draw(chat,30,60)},openChatAt:async({chat,msgContext})=>{window.__opened.push('at');if(msgContext.highlightMsg)throw new Error('lit');const n=msgContext.msg.n;draw(chat,Math.max(0,n-10),n+10)},closeChat:()=>{document.getElementById('pane').innerHTML=''},closeActiveChat:()=>{document.getElementById('pane').innerHTML=''}}},
};
window.require=(n)=>{if(!mods[n])throw new Error(n);return mods[n]};
window.WWebJS={getChat:async(x)=>chats[x],sendSeen:async(x)=>{await mods.WAWebUpdateUnreadChatAction.sendSeen({chat:chats[x]});return true}};
</script></body></html>`;

describe('a chat’s screenshot', { skip: !installed || !chrome }, () => {
  let browser;
  let page;
  let shooter;
  before(async () => {
    const puppeteer = createRequire(path.join(dir, 'package.json'))('puppeteer-core');
    browser = await puppeteer.launch({ executablePath: chrome, headless: true, defaultViewport: null, args: ['--no-first-run', '--window-size=780,560'] });
    page = (await browser.pages())[0];
    await page.setContent(PAGE);
    shooter = createShooter({ within, holdMs: 60_000 });
  });
  after(() => browser?.close());

  const stands = () =>
    page.evaluate(() => {
      const box = document.querySelector('.box').getBoundingClientRect();
      const main = document.querySelector('#main').getBoundingClientRect();
      const over = document.elementFromPoint(195, 400);
      return { win: [innerWidth, innerHeight, devicePixelRatio], main: [main.x, main.y, main.width, main.height], over: !!over.closest('#main'), side: document.getElementById('side').offsetWidth, rows: [...document.querySelectorAll('[data-id]')].filter((r) => r.getBoundingClientRect().bottom > box.top + 1 && r.getBoundingClientRect().top < box.bottom - 1).map((r) => r.textContent) };
    });

  it('the end of the chat, a phone’s size, nothing over it; nobody is told it was read', async () => {
    const r = await shooter.take(page, { chat: A, id: '', by: 0 });
    assert.equal(r.bytes.subarray(0, 3).toString('hex'), 'ffd8ff');
    // the JPEG's own size
    let i = 2;
    while (r.bytes[i + 1] < 0xc0 || r.bytes[i + 1] > 0xc2) i += 2 + r.bytes.readUInt16BE(i + 2);
    assert.deepEqual([r.bytes.readUInt16BE(i + 7), r.bytes.readUInt16BE(i + 5)], [SHOT.w * SHOT.scale, SHOT.h * SHOT.scale]);
    const s = await stands();
    assert.deepEqual(s.win, [SHOT.w, SHOT.h, SHOT.scale]);
    assert.deepEqual(s.main, [0, 0, SHOT.w, SHOT.h]);
    assert.equal(s.over, true);
    assert.equal(s.side, 0);
    assert.equal(s.rows.at(-1), 'm59');
    assert.deepEqual([r.by, r.up, r.down], [0, true, false]);
    assert.deepEqual(await page.evaluate(() => window.__seen), []);
  });

  it('higher and lower: the chat is not opened anew; older messages are loaded; the app’s own «read» goes', async () => {
    const r = await shooter.take(page, { chat: A, id: '', by: -500 });
    assert.deepEqual([r.by, r.up, r.down], [-500, true, true]);
    assert.equal((await stands()).rows.at(-1), 'm54');
    const far = await shooter.take(page, { chat: A, id: '', by: -4000 });
    assert.equal(far.by, -4000);
    assert.ok((await stands()).rows.includes('m15'));
    const top = await shooter.take(page, { chat: A, id: '', by: -60_000 });
    assert.equal((await stands()).rows[0], 'm0');
    assert.equal(top.up, false);
    assert.deepEqual(await page.evaluate(() => window.__opened), ['end']);
    await page.evaluate((x) => window.WWebJS.sendSeen(x), A);
    assert.deepEqual(await page.evaluate(() => window.__seen), [A]);
  });

  it('at a message: in sight, low on the screen, what it answers above it; then the end is the chat’s end', async () => {
    await shooter.close();
    await page.evaluate(() => (window.__opened.length = 0));
    await shooter.take(page, { chat: A, id: idOf(A, 12), by: 0 });
    const s = await stands();
    assert.ok(s.rows.includes('m12') && s.rows.includes('m9'));
    await shooter.take(page, { chat: A, id: '', by: 0 });
    assert.equal((await stands()).rows.at(-1), 'm59');
    assert.deepEqual(await page.evaluate(() => window.__opened), ['at', 'end']);
  });

  it('two at once, two chats — each its own; closed after: no chat open, the window as it was, «read» works again', async () => {
    await page.evaluate(() => (window.__seen.length = 0));
    await Promise.all([shooter.take(page, { chat: B, id: '', by: 0 }), shooter.take(page, { chat: A, id: '', by: 0 }), shooter.close()]);
    const now = await page.evaluate(() => ({ main: !!document.querySelector('#main'), marks: document.querySelectorAll('[data-mg-shot]').length, style: !!document.getElementById('mg-shot-style'), w: innerWidth, dpr: devicePixelRatio, side: document.getElementById('side').offsetWidth }));
    assert.equal(now.main || now.style || now.marks > 0, false);
    assert.ok(now.w > 700 && now.dpr !== SHOT.scale && now.side > 0, JSON.stringify(now));
    assert.deepEqual(await page.evaluate(() => window.__seen), []);
    await page.evaluate((x) => window.require('WAWebUpdateUnreadChatAction').sendSeen({ chat: window.require('WAWebCollections').Chat.get(x) }), A);
    assert.equal(await page.evaluate(() => window.__seen.length), 1);
  });

  it('closed by itself a moment after the last picture; what fails leaves nothing open', async () => {
    const quick = createShooter({ within, holdMs: 300, rowsMs: 2500 });
    await quick.take(page, { chat: A, id: '', by: 0 });
    assert.equal(await page.evaluate(() => !!document.querySelector('#main')), true);
    await new Promise((r) => setTimeout(r, 900));
    assert.equal(await page.evaluate(() => !!document.querySelector('#main')), false);
    await assert.rejects(quick.take(page, { chat: A, id: `true_${A}_NONE`, by: 0 }), { status: 404 });
    await assert.rejects(quick.take(page, { chat: '971500000099@c.us', id: '', by: 0 }), { status: 404 });
    // the messages come later than the chat: waited for
    await page.evaluate(() => {
      const Cmd = window.require('WAWebCmd').Cmd;
      const was = (window.__open = Cmd.openChatBottom);
      Cmd.openChatBottom = async (a) => {
        await was(a);
        const rows = document.querySelector('.rows');
        const kids = [...rows.children];
        rows.replaceChildren();
        setTimeout(() => rows.append(...kids), 1200);
      };
    });
    assert.ok((await quick.take(page, { chat: A, id: '', by: 0 })).bytes.length > 1000);
    await quick.close();
    // opened when it was given up on: closed by itself, nobody told; the next chat is the next chat
    await page.evaluate(() => {
      window.__seen.length = 0;
      window.require('WAWebCmd').Cmd.openChatBottom = async (a) => (await new Promise((r) => setTimeout(r, 1200)), window.__open(a));
    });
    const hasty = createShooter({ within, holdMs: 300, openMs: 400 });
    await assert.rejects(hasty.take(page, { chat: A, id: '', by: 0 }), /late/);
    await new Promise((r) => setTimeout(r, 1300));
    assert.deepEqual(await page.evaluate(() => [!!document.querySelector('#main'), window.__seen]), [false, []]);
    // another chat stays on the screen: its picture is not given as this one's; a chat that would not close is closed later
    await page.evaluate(() => {
      const Cmd = window.require('WAWebCmd').Cmd;
      Cmd.openChatBottom = window.__open;
      window.__shut = [Cmd.closeChat, Cmd.closeActiveChat];
      Cmd.closeChat = Cmd.closeActiveChat = () => {};
    });
    const stuck = createShooter({ within, holdMs: 300, againMs: 700, rowsMs: 1000 });
    await stuck.take(page, { chat: B, id: '', by: 0 });
    await stuck.close();
    await page.evaluate(() => (window.require('WAWebCmd').Cmd.openChatBottom = async () => {}));
    await assert.rejects(stuck.take(page, { chat: A, id: '', by: 0 }), { status: 404 });
    // the app's «read» of one chat lets no other's through
    await page.evaluate((a, b) => Promise.all([window.WWebJS.sendSeen(a), window.require('WAWebUpdateUnreadChatAction').sendSeen({ chat: window.require('WAWebCollections').Chat.get(b) })]), A, B);
    assert.deepEqual(await page.evaluate(() => window.__seen), [A]);
    await page.evaluate(() => {
      const Cmd = window.require('WAWebCmd').Cmd;
      Cmd.openChatBottom = window.__open;
      [Cmd.closeChat, Cmd.closeActiveChat] = window.__shut;
    });
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(await page.evaluate(() => !!document.querySelector('#main')), false);
    // «read» cannot be held back on some later WhatsApp Web: a chat with unread messages is not opened
    await page.evaluate(() => Object.freeze(Object.assign(window.require('WAWebUpdateUnreadChatAction'), { sendSeen: async () => window.__seen.push('x') })));
    await assert.rejects(quick.take(page, { chat: A, id: '', by: 0 }), /unread/);
    assert.equal(await page.evaluate(() => !!document.querySelector('#main')), false);
  });
});
