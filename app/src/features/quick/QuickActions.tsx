import { Button, Kbd, Menu } from '@mantine/core';
import { IconArrowDownLeft, IconArrowUpRight, IconCamera, IconCar, IconPlus, IconReceipt, type Icon } from '@tabler/icons-react';
import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { watchCamButton } from '../../services/camButton';
import { liveCameraAvailable } from '../../ui/camera';
import { clientLocked } from '../../ui/clientLock';
import { haptic, slideTicksAvailable, useHaptics } from '../../ui/haptics';
import { LiveCamera } from '../../ui/LiveCamera';
import { PlateScan, type ScanTally } from './PlateScan';
import { SheetFor } from '../../ui/lazy';
import { EntrySheet, type EntryPreset } from '../money/MoneyEntry';
import { holdCarShot } from '../orders/carShot';
import { EntryDetails } from '../money/LedgerTab';
import { AiMark } from '../ai/Ai';
import { useLang, useScreenLiveQuery } from '../../ui/hooks';
import { scanReceipt, type JobOption } from '../../services/receipts';
import { expenseEntry } from '../../domain/ledger';
import { db } from '../../db/db';
import { notifications } from '@mantine/notifications';
import { jobQuickNow, useJobPlusKind, type JobQuick } from '../../ui/jobQuick';
import { holdKeyboard } from '../../ui/keyboard';
import { barOf } from '../../ui/stack';

/*
 * The big button of the bar and its quick actions (v0.28). v1.108 (the owner's note №108: «почти всегда пользуюсь камерой для
 * создания заказа по фото авто и камерой для расходов. Замени большую кнопку плюс кнопкой камеры… дальше первым — расход по камере,
 * ручное добавление заказа, потом остальные; камеру для заметок полностью убрать»): it is a camera — a tap photographs the car, the
 * photo goes to "New job", which reads the plate off it (services/plateReader.ts). A press held, or a swipe up from it, brings the
 * actions up over it — the finger slides onto one and lets go there, and it runs (one movement, as the iPhone's quick actions); held
 * and let go in place, they stay for a tap: «Расход» (the receipt's camera), «Новый заказ» (typed), «Приход» (the money sheet).
 * On a job's screen it is «＋»: a tap adds a line, held — what goes to whom (ui/jobQuick.ts). On a PC — a right click on "New job".
 * The actions run right in the finger's lift (touchend). On an iPhone each action the finger slides onto ticks (v0.68,
 * the user: «вибро отклик должен быть оригинальный iPhone»): a hidden switch under the finger (`slideTicksAvailable`).
 */

export type QuickKey = 'photo' | 'in' | 'out' | 'order';

/** The phone's, nearest the thumb first: from the button up (its own tap is «Фото авто»). */
const QUICK: { key: QuickKey; icon: Icon; color: string }[] = [
  { key: 'out', icon: IconReceipt, color: 'red' },
  { key: 'order', icon: IconCar, color: 'cobalt' },
  { key: 'in', icon: IconArrowDownLeft, color: 'green' },
];
/** A PC's, under "New job" (a click there is the typed one). */
const QUICK_DESK: { key: QuickKey; icon: Icon; color: string }[] = [
  { key: 'photo', icon: IconCamera, color: 'cobalt' },
  { key: 'in', icon: IconArrowDownLeft, color: 'green' },
  { key: 'out', icon: IconArrowUpRight, color: 'red' },
];

/**
 * The actions and what they need on the page: the cameras, the money sheet. `live` — the phone's «＋»: «Фото номера»
 * is the camera inside the app (v0.31: it opens where a finger lets go after a slide, which the phone's own camera
 * does not — only for a tap); without one (plain http) and on a PC — the phone's camera / the file picker.
 */
export function useQuickActions(live = false) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const camera = useRef<HTMLInputElement>(null);
  const receiptInput = useRef<HTMLInputElement>(null);
  const [sheet, setSheet] = useState<EntryPreset | null>(null);
  const [cam, setCam] = useState<false | 'plate' | 'receipt'>(false);
  // A receipt being read on the server (v0.50): a pill says so; the expense's sheet opens once it is recorded.
  const [scanning, setScanning] = useState(false);
  const [recorded, setRecorded] = useState<{ id: string; others: JobOption[] } | null>(null);
  // What the camera read off its frames while it was aimed (v0.33): the plate goes with the photo when they agreed.
  const seen = useRef<ScanTally | undefined>(undefined);
  /** The car's photo into "New job" (with the plate the frames agreed on: it is in the job's form at once). */
  const shot = (file: File) => {
    const t = seen.current;
    seen.current = undefined;
    setCam(false);
    const plate = t?.stable ? { emirate: t.emirate, code: t.code, number: t.number, sure: true, codeSure: t.codeFrames >= 2, box: t.box } : undefined;
    navigate(`/orders/new?photo=${holdCarShot(file, plate)}`);
  };
  /**
   * A supplier's receipt photographed (v0.50): read on the garage's server, recorded as an expense in «Запчасти» with
   * the photo, tied to the job its parts are for — and its sheet opens for a look (the job, the sum, the way: a tap
   * each). Not read (no server, an unreadable paper) — the plain expense sheet, the photo already attached.
   */
  const receipt = (file: File) => {
    setCam(false);
    setScanning(true);
    void scanReceipt(file)
      .then((r) => {
        if (r.expense) {
          haptic('success');
          setRecorded({ id: r.expense.id, others: r.others });
        } else if (r.failed === 'twin' && r.twinId) {
          // Recorded before (v1.18.3, audit Д8): that expense opens, nothing is written again.
          haptic('warning');
          notifications.show({ color: 'orange', message: t('ai.receiptTwin') });
          setRecorded({ id: r.twinId, others: [] });
        } else {
          // Fuel, food, another kind of paper: read, but which category is the manager's call — the sheet, filled in, no word.
          if (r.failed !== 'kind') notifications.show({ color: 'orange', message: t(r.failed === 'unsure' ? 'ai.receiptCheck' : 'ai.receiptFailed') });
          setSheet({ kind: 'out', receipt: file, expense: r.fields ? { amountFils: r.fields.amountFils || undefined, vatFils: r.fields.vatFils || undefined, vendor: r.fields.vendor, note: r.fields.note, lines: r.fields.items.map((i) => ({ name: i.name, qty: i.qty })), date: r.fields.date } : undefined });
        }
      })
      .finally(() => setScanning(false));
  };
  /**
   * `slide` — the finger slid onto the action and let go there (the phone opens its own camera only for a tap).
   * «Расход» (v0.50.2, the user: «каждый раз запрашивается разрешение камеры»): by a tap — the phone's own camera, which
   * never asks (a home-screen web app on the iPhone is asked again a minute after the app's camera was let go, and at
   * every launch); by a slide — the app's camera (kept a few minutes after it closes — ui/camera.ts — so the next
   * receipt is not asked about again). Cancelled, or the camera's × — the sheet to type one without a paper.
   */
  const run = (k: QuickKey, slide = false) => {
    if (k === 'photo') {
      if (live && liveCameraAvailable()) setCam('plate');
      else camera.current?.click();
    } else if (k === 'out') {
      if (slide && live && liveCameraAvailable()) setCam('receipt');
      else receiptInput.current?.click();
    } else if (k === 'in') {
      // Its amount takes the keyboard as the sheet opens: held in the very touch (a slide ends on a touchend — ui/keyboard.ts).
      holdKeyboard();
      setSheet({ kind: k });
    } else if (k === 'order') navigate('/orders/new');
  };
  // The phone's own camera closed without a photo: the sheet to type the expense.
  useEffect(() => {
    const el = receiptInput.current;
    if (!el) return;
    const cancelled = () => setSheet({ kind: 'out' });
    el.addEventListener('cancel', cancelled);
    return () => el.removeEventListener('cancel', cancelled);
  }, []);
  const picked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (file) shot(file);
  };
  const pickedReceipt = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (file) receipt(file);
  };
  const nodes = (
    <>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden data-quick-camera onChange={picked} />
      <input ref={receiptInput} type="file" accept="image/*" capture="environment" hidden data-quick-receipt onChange={pickedReceipt} />
      {cam === 'plate' && (
        <LiveCamera
          label={t('quick.photo')}
          letGo
          onShot={shot}
          onClose={() => ((seen.current = undefined), setCam(false))}
          overlay={(video, live, shoot) => <PlateScan video={video} live={live} onTally={(x) => (seen.current = x)} onTap={shoot} />}
        />
      )}
      {cam === 'receipt' && <LiveCamera label={t('ai.receiptCamera')} onShot={receipt} onClose={() => (setCam(false), setSheet({ kind: 'out' }))} />}
      {scanning && (
        <div className="ai-scan-pill glass" role="status" data-ai-scanning>
          <AiMark size={20} busy />
          <span>{t('ai.receiptReading')}</span>
        </div>
      )}
      <SheetFor value={sheet} keyboard>{(s, o) => <EntrySheet opened={o} onClose={() => setSheet(null)} preset={s} />}</SheetFor>
      <SheetFor value={recorded}>{(r, o) => <RecordedExpense id={r.id} others={r.others} opened={o} onClose={() => setRecorded(null)} />}</SheetFor>
    </>
  );
  return { run, nodes };
}

/** The expense just recorded off a receipt, in its own sheet (the book's — the job, the category, the sum, the photo). */
function RecordedExpense({ id, others, opened, onClose }: { id: string; others: JobOption[]; opened: boolean; onClose: () => void }) {
  const lang = useLang();
  const data = useScreenLiveQuery(async () => {
    const [expense, cats] = await Promise.all([db.expenses.get(id), db.expenseCategories.toArray()]);
    return { expense, cats };
  }, [id]);
  // Taken back («Отменить» on the card) while its sheet is up: the sheet goes (a live read keeps its last value, so «gone» is a value).
  const gone = !!data && !data.expense;
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (gone) close.current();
  }, [gone]);
  const expense = data?.expense;
  if (!data || !expense) return null;
  const cat = data.cats.find((c) => c.id === expense.categoryId);
  // The other likely jobs, a tap each (v0.50.2) — not the one it is on now.
  const suggest = others.filter((o) => o.orderId !== expense.orderId);
  return <EntryDetails entry={{ ...expenseEntry(expense), cashAfter: 0, cardAfter: 0 }} label={cat ? (lang === 'ru' ? cat.nameRu : cat.nameEn) : ''} onClose={onClose} cats={data.cats} opened={opened} suggest={suggest} />;
}

/** A press held this long brings the actions up. */
const HOLD_MS = 320;
/** A finger moved up this far (px) before the hold brings them up at once. */
const SWIPE = 16;
/** A finger moved this far any other way before the hold is no press for the actions (the tap is the browser's). */
const SLOP = 10;
/** How far (px) a finger may be from an action, above or below, and still be on it. */
const REACH = 14;
/** How far (px) the hidden switch is put from the finger, to one side or the other (well past where its thumb turns). */
const SIDE = 320;

interface Press {
  x: number;
  y: number;
  id: number;
  touch: boolean;
  timer?: number;
  /** The actions came up during this press. */
  opened?: boolean;
  /** The finger went somewhere after they came up (letting go in place keeps them for a tap). */
  moved?: boolean;
}

/** The phone's big button: a camera (a tap — the car photographed, a new job by it), «＋» on a job (a tap — a line added); held or swiped up — the quick actions. */
export function QuickPlus() {
  const { t } = useTranslation();
  // On a job it stands alone, without the tabs (ui/stack.tsx): there it is «＋».
  const onJob = barOf(useLocation()) === 'plus';
  const jobKind = useJobPlusKind();
  const quick = useQuickActions(true);
  // v1.121: the iPhone's Lock Screen button (services/camButton.ts) — the car's camera by itself, as by a tap here. Not over another
  // camera, not on a job shown to its customer, not where the app has no camera of its own (the phone's opens only by a tap).
  const photo = useRef(quick.run);
  photo.current = quick.run;
  useEffect(() => watchCamButton(() => {
    if (liveCameraAvailable() && !clientLocked() && !document.querySelector('.cam')) photo.current('photo');
  }), []);
  const [open, setOpen] = useState<null | 'drag' | 'sticky'>(null);
  /** On a job's screen (v0.85): that job's actions instead of the app's. */
  const [jobItems, setJobItems] = useState<JobQuick[] | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<{ right: number; bottom: number }>({ right: 16, bottom: 100 });
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const hovered = useRef<string | null>(null);
  /** The action a finger let go on: it runs in the touch's end (where the iPhone lets a picker open). */
  const pending = useRef<string | null>(null);
  /** Until when a click is the end of a press that brought the actions up, not a tap. */
  const swallow = useRef(0);
  /** When the last tap opened a new job (a tap's click may come twice: the switch's own and the browser's). */
  const tapped = useRef(0);
  /*
   * The iPhone's tick as the finger slides (v0.68). WebKit follows a finger held on a switch and ticks each time the
   * finger is on the other side of the switch's middle; the switch lies over «＋» where the finger lands, then, held, it is
   * moved so the finger is far on its left (an even count of ticks) or far on its right (odd): each new action under the
   * finger moves it across — one tick, the switch's own. Anywhere else nothing of it shows or changes.
   */
  const [hapticsOn] = useHaptics();
  const ticking = hapticsOn && slideTicksAvailable();
  const tick = useRef<HTMLInputElement | null>(null);
  const ticks = useRef(0);
  const ticked = useRef<string | null>(null);
  const placeTick = (x: number) => {
    const sw = tick.current;
    const r = button.current?.getBoundingClientRect();
    if (!sw || !r) return;
    const dx = ticks.current % 2 === 0 ? x - r.left + SIDE : x - r.left - sw.offsetWidth - SIDE;
    sw.style.transform = `translateX(${Math.round(dx)}px)`;
  };
  const resetTick = () => {
    ticks.current = 0;
    ticked.current = null;
    // After the browser's own handling of the lift (the switch ends its following there).
    window.setTimeout(() => {
      if (tick.current) tick.current.style.transform = '';
    }, 0);
  };

  /** The actions come up — not on a job with nobody to send to yet (held there, «＋» is a tap: a line). */
  const show = (how: 'drag' | 'sticky'): boolean => {
    const job = jobQuickNow();
    if (onJob && !job?.list.length) return false;
    setJobItems(job?.list ?? null);
    const r = button.current?.getBoundingClientRect();
    if (r) setAnchor({ right: Math.max(8, window.innerWidth - r.right), bottom: Math.max(8, window.innerHeight - r.top + 12) });
    setOpen(how);
    haptic('medium');
    return true;
  };
  /**
   * A tap on a job's screen (v1.108): a line added, in the very tap (its field takes the keyboard); nothing to add — its actions.
   * The job still being read (tapped as it opened) — the keyboard is asked for now, the sheet comes with the job: never the camera
   * of another one.
   */
  const tapJob = () => {
    const act = () => {
      const job = jobQuickNow();
      if (!job || job.wait) return false;
      if (job.add) job.add();
      else show('sticky');
      return true;
    };
    if (act()) return;
    holdKeyboard();
    const here = location.hash;
    const until = performance.now() + 1500;
    const look = () => {
      if (location.hash !== here || act() || performance.now() > until) return;
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  };
  const close = () => {
    setOpen(null);
    setHover(null);
    hovered.current = null;
  };
  const point = (k: string | null) => {
    if (k === hovered.current) return;
    hovered.current = k;
    setHover(k);
    if (!k) return;
    haptic('selection');
    // A new action under the finger: the hidden switch goes to the finger's other side (iPhone).
    if (k !== ticked.current) {
      ticked.current = k;
      ticks.current++;
    }
  };
  /** The action under a finger: in the column of actions (a little wider), the nearest within reach above or below. */
  const at = (x: number, y: number): string | null => {
    let best: string | null = null;
    let near = Infinity;
    for (const el of menu.current?.querySelectorAll<HTMLElement>('[data-quick]') ?? []) {
      const r = el.getBoundingClientRect();
      if (x < r.left - 32 || x > r.right + 32) continue;
      const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (d < near) (near = d), (best = el.dataset.quick ?? null);
    }
    return near <= REACH ? best : null;
  };
  const go = (k: string, slide = false) => {
    close();
    const job = jobItems?.find((x) => x.key === k);
    if (job) job.run();
    else quick.run(k as QuickKey, slide);
  };

  // Escape closes them; so does the screen changing under them.
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className="tab-plus"
        aria-label={t(onJob ? 'job.addAny' : 'quick.camera')}
        data-plus={onJob ? 'line' : 'camera'}
        data-add-line={onJob && jobKind === 'add' ? 'any' : undefined}
        data-none={(onJob && jobKind === 'none') || undefined}
        aria-haspopup="menu"
        aria-expanded={!!open}
        data-open={open ? '' : undefined}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          if (open === 'sticky') return;
          const p: Press = { x: e.clientX, y: e.clientY, id: e.pointerId, touch: e.pointerType !== 'mouse' };
          press.current = p;
          // The switch starts from «off», over the button.
          if (tick.current) {
            tick.current.checked = false;
            tick.current.style.transform = '';
          }
          ticks.current = 0;
          ticked.current = null;
          // A mouse keeps its moves here when it leaves the button (a finger does by itself).
          if (!p.touch) e.currentTarget.setPointerCapture?.(e.pointerId);
          p.timer = window.setTimeout(() => {
            if (!show('drag')) return;
            p.opened = true;
            // Held until they come up: a tick with them (the switch moves at the finger's next stir).
            if (p.touch) ticks.current++;
          }, HOLD_MS);
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (!p || e.pointerId !== p.id) return;
          const dx = e.clientX - p.x;
          const dy = p.y - e.clientY;
          if (!p.opened) {
            if (dy > SWIPE && dy > Math.abs(dx)) {
              window.clearTimeout(p.timer);
              if (!show('drag')) return;
              p.opened = true;
              p.moved = true;
            } else if (Math.hypot(dx, dy) > SLOP) {
              window.clearTimeout(p.timer);
              press.current = null;
              // A finger that went sideways is no tap: the switch's own click at its lift opens nothing.
              swallow.current = performance.now() + 800;
            }
            return;
          }
          if (Math.hypot(dx, dy) > SLOP) p.moved = true;
          point(at(e.clientX, e.clientY));
          if (p.touch) placeTick(e.clientX);
        }}
        onPointerUp={(e) => {
          const p = press.current;
          if (!p || e.pointerId !== p.id) return;
          window.clearTimeout(p.timer);
          if (!p.opened) {
            press.current = null;
            return;
          }
          swallow.current = performance.now() + 800;
          const k = at(e.clientX, e.clientY);
          if (k && p.touch) pending.current = k;
          else if (k) go(k, true);
          else if (!p.moved) setOpen('sticky');
          else close();
          if (!p.touch) press.current = null;
        }}
        onTouchEnd={(e) => {
          const p = press.current;
          press.current = null;
          const k = pending.current;
          pending.current = null;
          // No click after a press that brought the actions up — it would land on what they opened. With the switch
          // (iPhone) the lift is its own to end (prevented, it would keep following the finger): its click is swallowed.
          if (p?.opened && e.cancelable && !tick.current) e.preventDefault();
          resetTick();
          if (k) go(k, true);
        }}
        onPointerCancel={() => {
          const p = press.current;
          press.current = null;
          resetTick();
          if (!p) return;
          window.clearTimeout(p.timer);
          if (p.opened && !p.moved) setOpen('sticky');
          else if (p.opened) close();
        }}
        onContextMenu={(e) => {
          // A right click on a PC; Android's long press: the actions, for a tap.
          e.preventDefault();
          if (!open && show('sticky')) swallow.current = performance.now() + 800;
        }}
        onClick={() => {
          if (performance.now() < swallow.current) return;
          if (open) return close();
          if (performance.now() - tapped.current < 600) return;
          tapped.current = performance.now();
          // On a job's screen — its line or its actions; elsewhere — the car's camera.
          if (onJob) tapJob();
          else quick.run('photo');
        }}
      >
        {onJob ? <IconPlus size={28} stroke={2.2} aria-hidden /> : <IconCamera size={27} stroke={2} aria-hidden />}
        {/* While its actions are up it is the way out of them. */}
        <IconPlus className="tab-plus-x" size={28} stroke={2.2} aria-hidden />
        {ticking && (
          <input
            ref={(el) => {
              tick.current = el;
              el?.setAttribute('switch', '');
            }}
            type="checkbox"
            className="quick-tick"
            tabIndex={-1}
            aria-hidden
            defaultChecked={false}
          />
        )}
      </button>
      {open &&
        createPortal(
          <div className="quick-layer" data-mode={open}>
            <div className="quick-scrim" onClick={close} aria-hidden />
            <div ref={menu} className="quick-menu" role="menu" aria-label={t('quick.title')} style={{ right: anchor.right, bottom: anchor.bottom }}>
              {(jobItems ?? QUICK).map((q, i) => (
                <button
                  key={q.key}
                  type="button"
                  role="menuitem"
                  className="quick-item glass"
                  data-quick={q.key}
                  data-job={jobItems ? '' : undefined}
                  data-hover={hover === q.key ? '' : undefined}
                  style={{ '--i': i } as CSSProperties}
                  onClick={() => go(q.key)}
                >
                  <span className="quick-label">{t(jobItems ? `quick.job.${q.key}` : `quick.${q.key}`)}</span>
                  <span className="row-icon" style={{ background: `var(--mantine-color-${q.color}-6)` }} aria-hidden>
                    <q.icon size={20} stroke={2} />
                  </span>
                </button>
              ))}
            </div>
          </div>,
          document.body,
        )}
      {quick.nodes}
    </>
  );
}

/** The PC's "New job": a click — a new job; a right click — the quick actions under it. */
export function QuickNewButton() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const quick = useQuickActions();
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* Only a right click opens it (a click is a new job): the menu's own toggling to open is not taken. */}
      <Menu opened={open} onChange={(o) => !o && setOpen(false)} position="bottom-start" width="target" shadow="md">
        <Menu.Target>
          <Button
            fullWidth
            leftSection={<IconPlus size={18} />}
            // Its key (v0.41): N, from anywhere on the PC (ui/desk.tsx).
            rightSection={<Kbd className="desk-kbd-on-fill">N</Kbd>}
            mb="lg"
            data-route={'/orders/new'} onClick={() => navigate('/orders/new')}
            onContextMenu={(e) => {
              e.preventDefault();
              setOpen(true);
            }}
          >
            {t('nav.newOrder')}
          </Button>
        </Menu.Target>
        <Menu.Dropdown aria-label={t('quick.title')}>
          {QUICK_DESK.map((q) => (
            <Menu.Item
              key={q.key}
              data-quick={q.key}
              leftSection={
                <span className="row-icon" style={{ background: `var(--mantine-color-${q.color}-6)` }} aria-hidden>
                  <q.icon size={18} stroke={2} />
                </span>
              }
              onClick={() => quick.run(q.key)}
            >
              {t(`quick.${q.key}`)}
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
      {quick.nodes}
    </>
  );
}
