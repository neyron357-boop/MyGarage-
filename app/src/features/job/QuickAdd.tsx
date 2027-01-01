import { ActionIcon, Button, Modal, Text, TextInput } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconArrowUp, IconBuildingStore, IconCornerDownLeft, IconEye, IconLock, IconMicrophone, IconMinus, IconPackage, IconPlayerStopFilled, IconPlus, IconReceipt, IconSearch, IconSparkles, IconStack2, IconTool, IconWand, IconX, type Icon } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { itemTitle, lineName } from '../../domain/items';
import { additionsOf, chosenGroup, groupLines, groupsChoice, groupTitle, placeFor, placeOf, type AddPlace, type PlaceTarget } from '../../domain/lineGroups';
import { sameOnJob, twinName } from '../../domain/lineTwins';
import { hintsFor } from '../../domain/together';
import type { JobTemplate } from '../../domain/types';
import { isLabourCharge, type SuggestionSet } from '../../domain/linePrices';
import { formatAed } from '../../domain/money';
import { autoMatches, exactTitle, guessKind, pastedLines, quickMatches, readTyped, sideOf, templateMatches, type AutoKind, type TypedLine } from '../../domain/quickAdd';
import { matchPartName } from '../../domain/partsVocab';
import { nameCount } from '../../domain/sides';
import { isService, servicePatch, servicePriceFor, type ServicePrice } from '../../domain/servicePrice';
import { fromNet, priceFromEntered, rateFor, vatModeOf } from '../../domain/vat';
import { aiAfterLine, aiOn, aiVoiceLines, type SaidLine } from '../../services/ai';
import { addItem, addTemplate, ensureLabourLine } from '../../services/estimate';
import { removeLines, syncStage } from '../../services/flow';
import { intoNewGroup } from '../../services/lineGroups';
import type { OrderBundle } from '../../services/orders';
import { Money } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useErrorText, useLang, usePhone } from '../../ui/hooks';
import { useLinesRecording, type LinesRecAfter } from '../../ui/linesRecording';
import { canRecord, clock, FOR_AI_BITS, useRecorder } from '../../ui/recorder';
import { forgetSuggestions, type LineKind } from './LineSheet';

/*
 * «Добавить позицию» — the job's one sheet for new lines (v0.81: «механик диктует — я быстро заполняю список»; v0.91.7: one field,
 * the kind found as it is typed). The line-items rework (18/12/2026, the brief: «10–20 позиций подряд без закрытия окон… поле ввода
 * и основные элементы управления сохраняют своё расположение… количество не дублируется…»):
 *  - one size while it is open: the sheet keeps its height (a phone — the room above the keyboard; a PC — a window that does not move),
 *    the field keeps its place (a phone — at the bottom, by the keyboard; a PC — at the top, a palette's). What changes is inside the
 *    list between: its rows, its scroll — nothing else moves with a letter typed, a suggestion gone, a line added;
 *  - one list of every suggestion (what usually goes with what was added, the templates, the history's titles, the catalogue's — each
 *    title once), the best first; ↑ ↓ through it, Enter takes the one marked;
 *  - right by the field, always the same row: what Enter adds — its kind (a tap: the next kind), its name as it goes on the job (the
 *    count written in it taken out — domain/quickAdd.ts `readTyped`) and how many (− +). Nothing typed — the kind of the lines to come
 *    (Авто · Запчасть · Работа · Услуга);
 *  - where they go (v1.151, the owner 31/12, №18 — «Один ＋»): «В заказ · Дополнение · Черновик · Совет» at the top, the open tab first,
 *    who sees them said under it; a tab is made with its first line;
 *  - what was added stays in sight at the sheet's edge, the newest first, each with × (to the job's bin) — and the lines the app added
 *    by itself with them (the labour charge, the alignment a part brought), so none comes unseen;
 *  - a list pasted at once — its lines to look over before they go;
 *  - the talk is recorded only by its button (v1.93), red only while it records; the lines said aloud — the microphone in the field.
 * A part and the labour charge come without a price (v1.62) — «+ Цена» has the history's; a service — at its own price by the nearest car
 * (v1.73); a price said («GEAR OIL -- 450», aloud) wins over all.
 */

/** v0.91.7: «Авто» first — the kind of each line found as it is typed (domain/quickAdd.ts `guessKind`); the others force it. */
export type QuickKind = LineKind | 'auto';
/** The kind of the lines to come (words only, as iOS's segments: four fit a phone's width). */
const MODES: { kind: QuickKind; label: string }[] = [
  { kind: 'auto', label: 'qa.auto' },
  { kind: 'part', label: 'job.addPart' },
  { kind: 'labor', label: 'qa.labor' },
  { kind: 'service', label: 'job.addService' },
];
const KIND_OF: Record<AutoKind, { icon: Icon; color: string; label: string }> = {
  part: { icon: IconPackage, color: 'orange', label: 'job.addPart' },
  labor: { icon: IconTool, color: 'blue', label: 'qa.labor' },
  service: { icon: IconBuildingStore, color: 'violet', label: 'job.addService' },
};
const NEXT_KIND: Record<AutoKind, AutoKind> = { part: 'labor', labor: 'service', service: 'part' };

/** A line's kind at its end, in its colour: the symbol and the word. */
function KindMark({ kind, unsure, compact }: { kind: AutoKind; unsure?: boolean; /** the list's rows: its symbol only (the word — its name for a screen reader and a mouse) */ compact?: boolean }) {
  const { t } = useTranslation();
  const k = KIND_OF[kind];
  const I = k.icon;
  return (
    <span className="qa-kind-mark" style={{ '--c': `var(--mantine-color-${k.color}-6)` } as React.CSSProperties} data-unsure={unsure || undefined} data-compact={compact || undefined} data-qa-kind={kind} {...(compact ? { role: 'img', 'aria-label': t(k.label), title: t(k.label) } : {})}>
      <I size={compact ? 14 : 13} stroke={2.4} aria-hidden />
      {!compact && t(k.label)}
    </span>
  );
}

/** v1.151: «＋ ещё одно» — the next line makes an addition of its own, though there is one still being made. */
const NEW = 'new';

/** Taps on the sheet's buttons keep the field's focus (and the keyboard): a mouse's press does not take it either. */
const keep = (e: React.MouseEvent) => e.preventDefault();

/** One row of the list: a title of the history (or of the catalogue), one that usually goes with what was added, or a template. */
interface QaRow {
  key: string;
  title: string;
  kind?: AutoKind;
  src: 'match' | 'together' | 'template';
  tpl?: JobTemplate;
}

/** A pasted list's line, its kind as its name says (a tap changes it). */
interface BatchLine extends TypedLine {
  key: number;
  kind: AutoKind;
  sure: boolean;
}

/** v1.151 (№18): the places of the switch, each with who sees its lines — the padlock, the eye, the sum. */
const PLACES: { place: AddPlace; icon: typeof IconLock }[] = [
  { place: 'job', icon: IconReceipt },
  { place: 'more', icon: IconReceipt },
  { place: 'draft', icon: IconLock },
  { place: 'advice', icon: IconEye },
];

export function QuickAddSheet({ b, kind, opened, onClose, suggestions, open, places, onPlaced }: { b: OrderBundle; kind: QuickKind; opened: boolean; onClose: () => void; suggestions?: SuggestionSet; /** v1.45 (#40): the group of lines open on the job — the new lines go into it, until another place is picked (v1.151). */ open: string; /** v1.151 (№18): the place is asked (not while the customer picks an option of a quote). */ places: boolean; /** The group a line went into: its tab opens. */ onPlaced: (group: string) => void }) {
  const { t } = useTranslation();
  const uiLang = useLang();
  const phone = usePhone();
  const { run } = useAction();
  /** The last line being added (its chip is already in sight): × waits for it. */
  const adding = useRef<Promise<unknown>>(Promise.resolve());
  const [mode, setMode] = useState<QuickKind>(kind);
  const [q, setQ] = useState('');
  // What Enter adds: its kind tapped on the row by the field (none — as the mode says, or as its name says), how many (none — as said).
  const [lineKind, setLineKind] = useState<AutoKind>();
  const [qtyOwn, setQtyOwn] = useState<number>();
  const [added, setAdded] = useState<{ id: string; title: string; kind?: AutoKind; qty: number; /** v1.101: it was on the job already */ twin?: boolean }[]>([]);
  const [batch, setBatch] = useState<BatchLine[] | null>(null);
  // v1.151 (the owner 31/12, №18, «Один ＋»): where the lines go — the open tab first; an addition, the draft, the recommendations are
  // made with their first line (`intoNewGroup`), never empty. `more` — the addition this sheet is at: the one it made, or «новая» asked.
  const [place, setPlace] = useState<AddPlace>('job');
  const [more, setMore] = useState<string>();
  const moreNow = useRef<string>();
  const setMoreAt = (id: string | undefined) => ((moreNow.current = id), setMore(id));
  const goes: PlaceTarget = place === 'more' && more === NEW ? { make: groupsChoice(b.order) ? 'choice' : 'parts' } : placeFor(b.order, b.items, place, more ?? open);
  /** Written into the place picked: its group, or a new one with this very line. */
  const into = async <T,>(put: (group?: string) => Promise<T>): Promise<T> => {
    if (!goes.make) {
      const out = await put(goes.id);
      onPlaced(goes.id ?? chosenGroup(b.order));
      return out;
    }
    const made = await intoNewGroup(b.order.id, goes.make, put, () => (place === 'more' ? moreNow.current : undefined));
    if (place === 'more') setMoreAt(made.group);
    onPlaced(made.group);
    return made.out;
  };
  // What the job has already (v0.99, audit З22): its suggestion is marked «уже есть». v1.101 (the owner's note №100: «защита от
  // случайных дублей»): where it would count beside it (domain/lineTwins.ts) — and such a line is added by a second tap only.
  // (a new option, draft or list of advice has nothing yet; a new addition counts with the rest of the job)
  const has = (title: string) => !(goes.make && goes.make !== 'parts') && !!sameOnJob(b.order, b.items, title, goes.id);
  /** The name a first tap was asked again for (it is on the job): the next tap or Enter on it adds it. */
  const [again, setAgain] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // The lines on the job as the sheet opened: what the app adds by itself after — the labour charge, a part's service — is said here.
  const before = useRef<Set<string> | null>(null);
  // v1.62: the talk while lines are added — kept as the job's voice note when stopped or the sheet closes. v1.93: only by its button.
  const heardTalk = useLinesRecording(b.order.id, opened);
  const recTap = () => {
    focus();
    if (heardTalk.since) {
      haptic('light');
      heardTalk.stop();
      return;
    }
    haptic('medium');
    void heardTalk.start().then((ok) => !ok && opened && notifications.show({ color: 'orange', message: t('qa.micNo'), autoClose: 3000 }));
  };
  useEffect(() => {
    if (!opened) {
      before.current = null;
      return;
    }
    before.current = new Set(b.items.map((i) => i.id));
    setMode(kind);
    setPlace(places ? placeOf(b.order, open) : 'job');
    setMoreAt(undefined);
    setQ('');
    setLineKind(undefined);
    setQtyOwn(undefined);
    setAdded([]);
    setBatch(null);
    setAgain(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, kind]);
  // Something else typed: the question of the line before goes.
  useEffect(() => setAgain(null), [q]);
  // The field takes the keyboard as the sheet opens (the tap that opened it held it up — ui/keyboard.ts).
  useEffect(() => {
    if (!opened) return;
    const id = requestAnimationFrame(() => field.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(id);
  }, [opened]);
  const focus = () => field.current?.focus({ preventScroll: true });

  const auto = mode === 'auto';
  // Work and services: typing finds any of them (linePrices.ts). v1.129 (the owner's note №150: «в подсказках оплата труда не нужны!»): a
  // labour charge is never offered — its place is under the job's lines (LabourPin.tsx).
  const set = !suggestions || auto ? undefined : mode === 'part' ? suggestions.part : q.trim() ? suggestions.work : suggestions[mode];
  // What is typed, read: «GEAR OIL -- 450» — the price; «× 2», «X4», «3 PCS» — the count (taken out of the name).
  const read = useMemo(() => readTyped(q), [q]);
  const query = read.name;
  // v0.91.7: the spelling put right at once by the parts' dictionary («BRAK PADS» → «BRAKE PADS»); the AI looks later.
  const dict = useMemo(() => (query.trim() ? matchPartName(query) : undefined), [query]);
  const fixedName = dict?.known && dict.changed ? dict.fixed : undefined;
  const autoList = useMemo(() => (auto ? autoMatches(suggestions, query, 12, fixedName) : []), [auto, suggestions, query, fixedName]);
  const kindOfMatch = useMemo(() => new Map(autoList.map((m) => [m.title, m.kind])), [autoList]);
  const exact = auto ? (exactTitle(suggestions?.part, query) ?? exactTitle(suggestions?.work, query)) : exactTitle(set, query);
  const typed = lineName((auto && fixedName ? fixedName : query).trim());
  const idle = !q.trim();

  // The job templates (audit 27/11) — before the first line added, and found by their name as it is typed.
  const templates = useLiveQuery(() => (opened ? db.jobTemplates.filter((x) => x.active).toArray() : Promise.resolve([] as JobTemplate[])), [opened]);
  const docLang = b.order.docLanguage ?? 'en';
  // What usually goes with what was just added (domain/together.ts): not on the job yet, a tap adds it.
  const onJob = useMemo(() => b.items.flatMap((i) => [i.titleEn, i.titleRu].filter((x): x is string => !!x)), [b.items]);
  const hints = useMemo(() => hintsFor(suggestions?.together, added.map((a) => a.title), [...onJob, ...added.map((a) => a.title)]), [suggestions, added, onJob]);

  /**
   * One list, each title once: (nothing typed) what goes with the last, the templates, the usual ones; (typed) the matches, then the
   * templates — the most relevant nearest the field: a phone's list is above it (its last section), a PC's under it (its first).
   */
  const sections = useMemo(() => {
    const seen = new Set<string>();
    const rows = (list: QaRow[]) => list.filter((r) => (r.src === 'template' ? true : !seen.has(r.title) && (seen.add(r.title), true)));
    const tplRow = (tpl: JobTemplate): QaRow => ({ key: `tpl:${tpl.id}`, title: uiLang === 'ru' ? tpl.titleRu : tpl.titleEn, src: 'template', tpl });
    if (idle) {
      const together = rows(hints.map((h) => ({ key: `with:${h.title}`, title: h.title, kind: h.kind, src: 'together' as const })));
      const tpls = !added.length ? (templates ?? []).map(tplRow) : [];
      const often = rows((auto ? autoList : quickMatches(set, '', 12).map((title) => ({ title, kind: undefined as AutoKind | undefined }))).map((m) => ({ key: `m:${m.title}`, title: m.title, kind: m.kind, src: 'match' as const })));
      const out = [
        { id: 'together' as const, rows: together },
        { id: 'templates' as const, rows: tpls },
        { id: 'often' as const, rows: often },
      ].filter((s) => s.rows.length);
      return phone ? out.reverse() : out;
    }
    const matches = rows((auto ? autoList : quickMatches(set, query, 12).map((title) => ({ title, kind: undefined as AutoKind | undefined }))).map((m) => ({ key: `m:${m.title}`, title: m.title, kind: m.kind, src: 'match' as const })));
    const tpls = templateMatches(templates ?? [], query).map(tplRow);
    const out = [
      { id: 'matches' as const, rows: matches },
      { id: 'templates' as const, rows: tpls },
    ].filter((s) => s.rows.length);
    return phone ? out.reverse() : out;
  }, [idle, hints, added.length, templates, auto, autoList, set, query, uiLang, phone]);
  const flat = useMemo(() => sections.flatMap((s) => s.rows), [sections]);
  // ↑ ↓ through the list, Enter takes the one marked (v0.99, audit К20: a PC typed and then reached for the mouse).
  const [cursor, setCursor] = useState(-1);
  useEffect(() => setCursor(-1), [query, idle]);
  // A new word typed: the list from its first (best) row.
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [query]);
  useEffect(() => {
    if (cursor < 0) return;
    listRef.current?.querySelector<HTMLElement>(`[data-row-n="${cursor}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);
  const marked = cursor >= 0 ? flat[cursor] : undefined;

  /** A title's suggestion, from the set it is in. */
  const sugOf = (title: string) => (auto ? (kindOfMatch.get(title) === 'part' ? suggestions?.part : suggestions?.work)?.list.get(title) ?? suggestions?.part.list.get(title) ?? suggestions?.work.list.get(title) : set?.list.get(title));
  const incl = b.settings.pricesIncludeVat;
  /** A price typed after «--», with VAT as the line will show it. */
  const typedGross = (fils: number) => (incl ? fils : fromNet(fils, b.settings.vatRateBp).gross);
  /**
   * v1.73: a service's own price by the nearest car — none for a part or the labour charge. `asPart` — the mode or the name says it is a
   * part.
   */
  const svcPrice = (titleEn?: string, titleRu?: string, asPart = false): ServicePrice | undefined => (asPart || !isService('labor', titleEn, titleRu) ? undefined : servicePriceFor(suggestions?.svc, titleEn, titleRu));
  /** As the job's line will show it: per piece, with VAT. */
  const svcGross = (p: ServicePrice) => p.gross ?? fromNet(p.fils, p.rate ?? b.settings.vatRateBp).gross;
  /** A title's own kind: forced by the mode, the history's, else as its name says. */
  const kindOfTitle = (title: string): { kind: AutoKind; sure: boolean } =>
    mode !== 'auto' ? { kind: mode, sure: true } : kindOfMatch.has(title) ? { kind: kindOfMatch.get(title)!, sure: true } : guessKind(title, suggestions, matchPartName(title).known);

  // What Enter adds, said by the row by the field: the row marked, else the title typed as the history has it, else what is typed.
  const target = marked && marked.src !== 'template' ? marked.title : marked ? undefined : (exact ?? (typed || undefined));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const targetKind = useMemo(() => (target ? kindOfTitle(target) : undefined), [target, mode, kindOfMatch, suggestions]);
  const shownKind: AutoKind | undefined = target ? (lineKind ?? targetKind!.kind) : undefined;
  // How many: as set by − +, else the count written («× 2»), else as many as the name asks for («LEFT & RIGHT» — two), else one.
  const nameAsks = target ? nameCount(target) : undefined;
  const qtyRead = read.count ?? nameAsks;
  const qty = qtyOwn ?? qtyRead ?? 1;
  const byName = qtyOwn === undefined && !!qtyRead && qtyRead > 1;

  /** The same tap twice (a double tap, Enter held): one line. */
  const last = useRef({ name: '', at: 0 });
  /** `heard` (audit 27/11): a line said aloud — its number and the price said for it. */
  const add = (title: string, opts: { kind?: AutoKind; qty?: number; heard?: { qty?: number; priceFils?: number }; price?: number } = {}) => {
    // In the tap: the keyboard stays up for the next one. A line said aloud comes when the AI has heard it — the field is the manager's
    // meanwhile (v1.40.6): what they typed stays, and the focus is not taken out of a tap.
    const heard = opts.heard;
    if (!heard) focus();
    const name = lineName(title.trim());
    if (!name) return;
    if (!heard && last.current.name === name && Date.now() - last.current.at < 700) return;
    last.current = { name, at: Date.now() };
    // v1.101 (note №100): already on the job where it would count beside it — the first tap asks («уже есть · ещё раз?»), the
    // second adds. Said aloud or pasted (looked over in its list): added, and marked in the strip as one that was there.
    const twin = has(name);
    if (twin && !heard && again !== twinName(name)) {
      setAgain(twinName(name));
      haptic('warning');
      return;
    }
    const s = sugOf(name);
    const guess = opts.kind ? { kind: opts.kind, sure: true } : kindOfTitle(name);
    const kindNow: AutoKind = guess.kind;
    const n = heard?.qty && heard.qty > 1 ? heard.qty : (opts.qty ?? 1);
    // Fewer than the name asks for, set so on purpose: the price is for all of them (as «Цена за N»), nothing to fix by itself.
    const asks = nameCount(name);
    const noted = asks && n < asks && opts.qty !== undefined ? asks : undefined;
    if (!heard) {
      setQ('');
      setLineKind(undefined);
      setQtyOwn(undefined);
      setCursor(-1);
    }
    return (adding.current = run(async () => {
      const lineKind = kindNow === 'part' ? 'part' : 'labor';
      // A name of the history keeps both its languages; a typed one goes where its letters belong.
      const titles = s ? { titleRu: s.titleRu || name, titleEn: s.titleEn || name } : /[а-яё]/i.test(name) ? { titleRu: name } : { titleEn: name };
      // A price typed after «--» — the sale price, as «+ Цена» takes it (with VAT or without, as the line's prices are typed).
      // A part's and the labour charge's history price is not taken (v1.62); a service — its own price by the nearest car (v1.73).
      const own = heard ? heard.priceFils : opts.price;
      const vat = vatModeOf(s ? { vatRateBp: s.rate, unitGrossFils: s.gross } : undefined, incl);
      const svc = own ? undefined : svcPrice(titles.titleEn, titles.titleRu, lineKind === 'part');
      const price = own ? { ...priceFromEntered(own, b.settings.vatRateBp, vat), vatRateBp: rateFor(vat, b.settings.vatRateBp) } : svc ? servicePatch(svc) : {};
      // v1.129 (№150): a labour charge typed with what it is for («LABOUR CHARGE: WIPER MOTOR») — its words kept, its price by them.
      const said = kindNow === 'labor' && isLabourCharge(name) && /:\s*\S/.test(name);
      const item = await into((group) => addItem(b.order.id, { kind: lineKind, block: 'A', qty: n, ...(noted ? { qtyNoted: noted } : {}), ...titles, ...(said ? { ownName: true } : {}), ...price, ...(!guess.sure ? { autoKind: true as const } : {}), ...(group ? { group } : {}) }));
      // In sight as soon as it is on the job (v1.40.3, the iPhone recording of 03/12: the line showed 0.13 s after Enter, its chip here
      // 0.43 s — it waited for the labour charge's price, read from the whole history).
      haptic('light');
      setAdded((a) => [{ id: item.id, title: name, kind: kindNow, qty: item.qty, ...(twin ? { twin: true } : {}) }, ...a]);
      // A job's first part brings its labour charge (v0.90, #70): last of the lines, named and priced by itself.
      await ensureLabourLine(b.order.id, item.group);
      await syncStage(b.order.id);
      forgetSuggestions();
      // Every line's name looked at, and the labour charge said by the parts (v0.86) — in the background.
      aiAfterLine(item.id);
    }));
  };
  /** Enter, the arrow, a tap on the row by the field: what it says. */
  const addTarget = () => {
    if (marked?.src === 'template' && marked.tpl) return addTpl(marked.tpl);
    if (!target) return;
    return add(target, { kind: lineKind ?? (mode !== 'auto' ? mode : undefined), qty: qtyOwn !== undefined || read.count !== undefined ? qty : undefined, price: read.priceFils });
  };
  /** A row of the list tapped: that title — what was typed after «--» and the count written go with it. */
  const addRow = (r: QaRow) => {
    if (r.src === 'template' && r.tpl) return addTpl(r.tpl);
    const n = qtyOwn ?? read.count;
    return add(r.title, { kind: r.kind ?? (mode !== 'auto' ? mode : undefined), qty: !idle && n !== undefined ? n : undefined, price: idle ? undefined : read.priceFils });
  };

  /**
   * Dictated (audit 27/11): the microphone in the field — tap, say the lines («колодки передние, диски обе, развал»), tap again. The
   * garage's AI hears them once (services/ai.ts `aiVoiceLines`); each comes on the job as if typed — and each is in sight with ×.
   */
  // (v1.86, the AI audit С6: heard by the AI only — a light recording)
  const rec = useRecorder({ bits: FOR_AI_BITS });
  const errorText = useErrorText();
  const [hearing, setHearing] = useState(false);
  const canDictate = opened && canRecord() && aiOn();
  const sayLines = async (lines: SaidLine[]) => {
    for (const l of lines) {
      const fix = matchPartName(l.name);
      const name = lineName((fix.known && fix.changed ? fix.fixed : l.name).trim());
      const own = guessKind(name, suggestions, fix.known);
      const kind: AutoKind = own.sure ? own.kind : l.kind;
      await add(name, { kind, heard: { qty: l.qty, priceFils: l.price > 0 ? Math.round(l.price * 100) : undefined } });
    }
  };
  const dictate = async () => {
    if (rec.recording) return rec.stop();
    haptic('light');
    const stop = window.setTimeout(() => rec.stop(), 60_000);
    let r: { blob: Blob; seconds: number } | null = null;
    try {
      r = await rec.start(heardTalk.stream());
    } catch (e) {
      notifications.show({ color: 'red', message: errorText(e) });
    } finally {
      window.clearTimeout(stop);
    }
    if (!r || r.seconds < 0.8) return;
    setHearing(true);
    try {
      const heard = await aiVoiceLines(r.blob);
      if (!heard?.lines.length) notifications.show({ message: t('qa.voiceNone'), autoClose: 2500 });
      else await sayLines(heard.lines);
    } catch (e) {
      notifications.show({ color: 'red', message: errorText(e) });
    } finally {
      setHearing(false);
    }
  };

  /** Added by mistake: off the job at once (into its bin, as any draft line taken off). */
  const takeOff = (id: string) => {
    focus();
    setAdded((a) => a.filter((x) => x.id !== id));
    void run(async () => {
      // Its chip shows before its labour charge is settled: that first, then the line off (and the labour after it).
      await adding.current;
      await removeLines([id], { added: true });
      haptic('light');
    });
  };

  const addTpl = (tpl: JobTemplate) => {
    focus();
    setQ('');
    setCursor(-1);
    return run(async () => {
      // Without prices (v1.62): neither the history's nor the template's figure — each is put by «+ Цена»; a service of it — its own
      // price by the nearest car (v1.73), else none either.
      const prices = tpl.items.map((ti) => {
        const p = ti.kind === 'labor' ? svcPrice(lineName(ti.titleEn ?? ''), lineName(ti.titleRu ?? '')) : undefined;
        return p ? servicePatch(p) : null;
      });
      const lines = await into((group) => addTemplate(b.order.id, tpl.id, 'A', prices, group));
      // v1.101: a template's line that was on the job already — marked in the strip, × a tap away.
      const twinOf = (l: { titleEn?: string; titleRu?: string }) => [l.titleEn, l.titleRu].some((x) => !!x && has(x));
      await syncStage(b.order.id);
      forgetSuggestions();
      haptic('light');
      setAdded((a) => [...lines.map((l) => ({ id: l.id, title: lineName((docLang === 'ru' ? l.titleRu || l.titleEn : l.titleEn || l.titleRu) ?? ''), kind: (l.kind === 'part' ? 'part' : 'labor') as AutoKind, qty: l.qty, ...(twinOf(l) ? { twin: true } : {}) })).reverse(), ...a]);
    });
  };

  /** A pasted list, looked over: each line as if typed, in its order. */
  const addBatch = (lines: BatchLine[]) => {
    setBatch(null);
    focus();
    void (async () => {
      for (const l of lines) await add(l.name, { kind: l.kind, qty: l.count, price: l.priceFils, heard: { qty: l.count, priceFils: l.priceFils } });
    })();
  };
  const onPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!/\r?\n/.test(text.trim())) return;
    const lines = pastedLines(text);
    if (lines.length < 2) return;
    e.preventDefault();
    haptic('selection');
    setBatch(lines.map((l, n) => ({ ...l, key: n, ...guessKind(l.name, suggestions, matchPartName(l.name).known) })));
  };

  // The lines the app put on the job by itself since the sheet opened (the labour charge, the alignment a part brought) — said with
  // the added ones, so none comes unseen; × takes such a line off as any.
  const mine = new Set(added.map((a) => a.id));
  const byItself = opened && before.current ? b.items.filter((i) => !before.current!.has(i.id) && !mine.has(i.id) && i.approvalState === 'draft' && (i.autoLabour || i.follow)) : [];

  const placeholder = t(mode === 'auto' ? 'qa.autoPlaceholder' : mode === 'part' ? 'qi.partPlaceholder' : mode === 'labor' ? 'qi.workPlaceholder' : 'qi.servicePlaceholder');
  const caption = (id: string) => t(id === 'together' ? 'qa.together' : id === 'templates' ? 'qa.templates' : id === 'often' ? 'qa.often' : 'qa.found');
  const pill = (k: AutoKind, sparkle: boolean) => {
    const I = sparkle ? IconSparkles : KIND_OF[k].icon;
    return <I size={14} stroke={2.4} aria-hidden />;
  };

  // What this sheet added (the newest first) and what the app added with it: each a tap away from coming off again.
  const strip = (added.length > 0 || byItself.length > 0) && (
    <div key="strip" className="qa-added fade-row" aria-label={t('qa.addedN', { n: added.length })}>
      {added.map((a) => (
        <span key={a.id} className="qa-added-name" data-kind={a.kind} data-twin={a.twin || undefined} title={a.twin ? t('qa.twinAdded') : undefined}>
          <span className="qa-added-text">{a.title}</span>
          {a.twin && <span className="qa-added-twin">{t('qa.twinShort')}</span>}
          {a.qty > 1 && <span className="qa-added-qty tnum">×{a.qty}</span>}
          <button type="button" className="qa-added-x" aria-label={t('qa.undo', { name: a.title })} onMouseDown={keep} onClick={() => takeOff(a.id)}>
            <IconX size={14} stroke={2.6} />
          </button>
        </span>
      ))}
      {byItself.map((i) => (
        <span key={i.id} className="qa-auto-name" data-qa-auto={i.follow ? 'follow' : 'labour'} title={t(i.follow ? 'qa.autoFollow' : 'qa.autoLabour')}>
          <IconWand size={13} stroke={2.2} aria-hidden />
          <span className="qa-added-text">{itemTitle(i, docLang).split(':')[0]}</span>
          <button type="button" className="qa-added-x" aria-label={t('qa.undo', { name: itemTitle(i, docLang) })} onMouseDown={keep} onClick={() => takeOff(i.id)}>
            <IconX size={14} stroke={2.6} />
          </button>
        </span>
      ))}
    </div>
  );

  // Where they go, one tap (the keyboard stays), and quietly under it who sees them.
  const PlaceIcon = PLACES.find((p) => p.place === place)!.icon;
  const choice = groupsChoice(b.order);
  const placeWord = (p: AddPlace) => t(p === 'job' ? 'qa.place.job' : p === 'more' ? (choice ? 'lg.addChoice' : 'lg.addParts') : p === 'draft' ? 'lg.addDraft' : 'qa.place.advice');
  const hasMore = place === 'more' && !!goes.id && groupLines(b.order, b.items, goes.id).length > 0;
  const where = places && (
    <div key="where" className="qa-where">
      <div className="qa-places" role="radiogroup" aria-label={t('qa.place.label')}>
        {PLACES.map((p) => (
          <button
            key={p.place}
            type="button"
            role="radio"
            aria-checked={place === p.place}
            data-active={place === p.place}
            className="qa-kind"
            onMouseDown={keep}
            onClick={() => {
              focus();
              if (place !== p.place) haptic('selection');
              setAgain(null);
              setPlace(p.place);
            }}
            data-qa-place={p.place}
          >
            <span>{placeWord(p.place)}</span>
          </button>
        ))}
      </div>
      <div className="qa-place-says" data-qa-place-says={goes.make ? 'new' : 'have'}>
        <PlaceIcon size={15} stroke={2} aria-hidden />
        <span className="qa-place-text" aria-live="polite">
          {t(place === 'job' ? 'qa.place.jobSays' : place === 'draft' ? 'qa.place.draftSays' : place === 'advice' ? 'qa.place.adviceSays' : choice ? 'qa.place.choiceSays' : 'qa.place.moreSays')}
          {/* Which one — once there are two, or it has a name of his own. */}
          {hasMore && (additionsOf(b.order, b.items).length > 1 || !!b.order.lineGroups?.find((g) => g.id === goes.id)?.name) && ` · ${groupTitle(b.order, goes.id!, uiLang)}`}
        </span>
        {hasMore && (
          // Into the addition there is — or one more of its own.
          <button
            type="button"
            className="qa-place-new"
            onMouseDown={keep}
            onClick={() => {
              focus();
              haptic('selection');
              setAgain(null);
              setMoreAt(NEW);
            }}
            data-qa-place-new
          >
            {t('qa.place.another')}
          </button>
        )}
      </div>
    </div>
  );

  let n = -1;
  const list = (
    <div key="list" className="qa-scroll" ref={listRef}>
      {batch ? (
        // A list pasted: its lines to look over — each its kind (a tap changes it), how many, × leaves it out.
        <div className="qa-list ios-group" data-qa-batch={batch.length}>
          {batch.map((l) => (
            <div key={l.key} className="qa-row qa-batch-row">
              <button
                type="button"
                className="qa-kind-pill"
                style={{ '--c': `var(--mantine-color-${KIND_OF[l.kind].color}-6)` } as React.CSSProperties}
                data-unsure={!l.sure || undefined}
                aria-label={`${t(KIND_OF[l.kind].label)} — ${t('qa.kindNext')}`}
                onMouseDown={keep}
                onClick={() => setBatch((x) => x!.map((y) => (y.key === l.key ? { ...y, kind: NEXT_KIND[y.kind], sure: true } : y)))}
                data-qa-kind={l.kind}
              >
                {pill(l.kind, false)}
                {t(KIND_OF[l.kind].label)}
              </button>
              <span className="qa-name">{l.name}</span>
              {has(l.name) && (
                <span className="qa-have" data-qa-have>
                  {t('qa.have')}
                </span>
              )}
              {l.count !== undefined && l.count !== 1 && <span className="qa-qty-read tnum">×{l.count}</span>}
              {!!l.priceFils && <span className="qa-price tnum">{formatAed(l.priceFils, uiLang, false)}</span>}
              <button type="button" className="qa-added-x" aria-label={t('qa.undo', { name: l.name })} onMouseDown={keep} onClick={() => setBatch((x) => (x!.length > 1 ? x!.filter((y) => y.key !== l.key) : null))}>
                <IconX size={14} stroke={2.6} />
              </button>
            </div>
          ))}
        </div>
      ) : !idle && !sections.length && mode !== 'labor' ? (
        <Text className="qa-caption qa-none" data-qa-none>
          {t('qa.none')}
        </Text>
      ) : (
        sections.map((s) => (
          <div key={s.id} className="qa-section" data-qa-section={s.id} {...(s.id === 'templates' ? { 'data-qa-templates': true } : s.id === 'together' ? { 'data-qa-together': true } : {})}>
            <Text className="qa-caption">{caption(s.id)}</Text>
            <div className="qa-list ios-group" role="listbox" aria-label={caption(s.id)}>
              {s.rows.map((r) => {
                n += 1;
                const at = n;
                const on = cursor === at;
                if (r.src === 'template' && r.tpl)
                  return (
                    <button key={r.key} type="button" role="option" aria-selected={on} data-cursor={on || undefined} data-row-n={at} className="qa-row qa-tpl" data-qa-template={r.tpl.id} onMouseDown={keep} onClick={() => addRow(r)}>
                      <IconStack2 size={17} stroke={2} className="qa-tpl-icon" aria-hidden />
                      <span className="qa-name qa-tpl-name">{r.title}</span>
                      <span className="qa-tpl-n tnum">{t('qa.tplN', { count: r.tpl.items.length })}</span>
                    </button>
                  );
                const sg = sugOf(r.title);
                const k = auto ? (r.kind ?? kindOfMatch.get(r.title)) : undefined;
                return (
                  // Names only (v1.62): no price of a part or the labour charge here — the history's prices are in «+ Цена»; a service's
                  // own price by the nearest car (v1.73) — the one it comes with.
                  <button key={r.key} type="button" role="option" aria-selected={on} data-cursor={on || undefined} data-row-n={at} className="qa-row" data-side={sideOf(r.title)} onMouseDown={keep} onClick={() => addRow(r)}>
                    <span className="qa-name">{r.title}</span>
                    {has(r.title) && (
                      <span className="qa-have" data-qa-have data-again={again === twinName(r.title) || undefined}>
                        {t(again === twinName(r.title) ? 'qa.again' : 'qa.have')}
                      </span>
                    )}
                    {k && <KindMark kind={k} compact />}
                    {!idle && read.priceFils ? (
                      <Text span className="qa-price tnum" data-typed-price>
                        {formatAed(read.priceFils, uiLang, false)}
                      </Text>
                    ) : (
                      <SvcPriceCell p={svcPrice(sg?.titleEn || r.title, sg?.titleRu, auto ? k === 'part' : mode === 'part')} gross={svcGross} />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))
      )}
    </div>
  );

  // Right by the field, always the same row: a list pasted — «Добавить · N»; something typed (or a row marked) — what Enter adds;
  // nothing — the kind of the lines to come.
  const slot = (
    <div key="slot" className="qa-slot">
      {batch ? (
        <div className="qa-batch-bar">
          <Button variant="default" onMouseDown={keep} onClick={() => (setBatch(null), focus())}>
            {t('common.cancel')}
          </Button>
          <Button onMouseDown={keep} onClick={() => addBatch(batch)} data-qa-batch-add>
            {t('qa.addAll', { n: batch.length })}
          </Button>
        </div>
      ) : marked?.tpl ? (
        <div className="qa-preview" data-qa-preview>
          <button type="button" className="qa-row qa-target qa-tpl" onMouseDown={keep} onClick={() => void addTpl(marked.tpl!)} aria-label={t('qa.addTyped', { name: marked.title })}>
            <IconCornerDownLeft size={15} stroke={2.2} className="qa-enter" aria-hidden />
            <IconStack2 size={16} stroke={2} className="qa-tpl-icon" aria-hidden />
            <span className="qa-name qa-tpl-name">{marked.title}</span>
            <span className="qa-tpl-n tnum">{t('qa.tplN', { count: marked.tpl.items.length })}</span>
          </button>
        </div>
      ) : target && shownKind ? (
        <div className="qa-preview" data-qa-preview>
          <button
            type="button"
            className="qa-kind-pill"
            style={{ '--c': `var(--mantine-color-${KIND_OF[shownKind].color}-6)` } as React.CSSProperties}
            data-unsure={(!lineKind && mode === 'auto' && !targetKind?.sure) || undefined}
            aria-label={`${t(KIND_OF[shownKind].label)} — ${t('qa.kindNext')}`}
            onMouseDown={keep}
            onClick={() => {
              haptic('selection');
              setLineKind(NEXT_KIND[shownKind]);
            }}
            data-qa-kind={shownKind}
          >
            {pill(shownKind, !lineKind && mode === 'auto')}
            {t(KIND_OF[shownKind].label)}
          </button>
          <button type="button" className={marked ? 'qa-row qa-target' : 'qa-row qa-new qa-target'} data-known={(!!exact && !marked) || undefined} onMouseDown={keep} onClick={() => void addTarget()} aria-label={t('qa.addTyped', { name: target })}>
            <IconCornerDownLeft size={15} stroke={2.2} className="qa-enter" aria-hidden />
            <span className="qa-name">{target}</span>
            {/* v1.101 (note №100): on the job already — said before Enter; asked once Enter is pressed (the next adds). */}
            {has(target) && (
              <span className="qa-have" data-qa-have data-again={again === twinName(target) || undefined}>
                {t(again === twinName(target) ? 'qa.again' : 'qa.have')}
              </span>
            )}
            {/* v0.91.7: put right by the dictionary as it was typed. */}
            {fixedName && !marked && target === fixedName && (
              <span className="qa-fixed" data-qa-fixed>
                {t('qa.fixed')}
              </span>
            )}
            {read.priceFils ? (
              <Text span className="qa-price tnum" data-typed-price>
                {formatAed(read.priceFils, uiLang, false)}
                {!incl && <span className="qa-price-gross">{` = ${formatAed(typedGross(read.priceFils), uiLang, false)}`}</span>}
              </Text>
            ) : has(target) ? null : (
              // on the job already: the name and «ещё раз?» first — the price is the line's on the job, shown in the list above
              <SvcPriceCell p={svcPrice(target, undefined, shownKind === 'part')} gross={svcGross} />
            )}
          </button>
          {shownKind !== 'labor' && (
            <span className="qa-qty" data-by-name={byName || undefined} data-qa-qty={qty}>
              <button type="button" className="qa-qty-btn" aria-label={t('qty.less')} disabled={qty <= 1} onMouseDown={keep} onClick={() => (haptic('selection'), setQtyOwn(Math.max(1, qty - 1)))}>
                <IconMinus size={14} stroke={2.6} />
              </button>
              <span className="qa-qty-n tnum" title={byName ? t('appSet.name') : undefined}>
                {byName && <IconWand size={11} stroke={2.4} aria-hidden />}
                {qty}
              </span>
              <button type="button" className="qa-qty-btn" aria-label={t('qty.more')} disabled={qty >= 99} onMouseDown={keep} onClick={() => (haptic('selection'), setQtyOwn(Math.min(99, qty + 1)))}>
                <IconPlus size={14} stroke={2.6} />
              </button>
            </span>
          )}
        </div>
      ) : (
        // The kind of the lines to come: one tap — the keyboard stays.
        <div className="qa-kinds" role="radiogroup" aria-label={t('qa.kind')}>
          {MODES.map(({ kind: k, label }) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={mode === k}
              data-active={mode === k}
              className="qa-kind"
              onMouseDown={keep}
              onClick={() => {
                focus();
                if (mode !== k) haptic('selection');
                setMode(k);
              }}
              data-qa-mode={k}
            >
              <span>{t(label)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  const fieldEl = (
    <TextInput
      key="field"
      ref={field}
      className="qa-field"
      aria-label={placeholder}
      placeholder={rec.recording ? t('qa.listening', { time: clock(rec.seconds) }) : hearing ? t('qa.hearing') : placeholder}
      // Closed only while the microphone is on. While the AI hears the recording (up to 90 s) the field takes typing (v1.40.6).
      readOnly={rec.recording}
      data-dictating={rec.recording || undefined}
      value={q}
      onChange={(e) => setQ(e.currentTarget.value)}
      onPaste={onPaste}
      data-autofocus
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="characters"
      spellCheck={false}
      enterKeyHint="next"
      leftSection={<IconSearch size={18} stroke={2} />}
      rightSection={
        typed || marked ? (
          <ActionIcon size={34} radius="xl" variant="filled" aria-label={t('qa.add')} onMouseDown={keep} onClick={() => void addTarget()}>
            <IconArrowUp size={18} stroke={2.6} />
          </ActionIcon>
        ) : canDictate ? (
          // Audit 27/11: the lines said aloud — tap, speak, tap.
          <ActionIcon
            size={34}
            radius="xl"
            variant={rec.recording ? 'filled' : 'subtle'}
            color={rec.recording ? 'red' : 'gray'}
            loading={hearing}
            aria-label={t(rec.recording ? 'qa.stop' : 'qa.voice')}
            onClick={() => void dictate()}
            data-qa-voice={rec.recording ? 'on' : 'off'}
          >
            {rec.recording ? <IconPlayerStopFilled size={16} /> : <IconMicrophone size={18} stroke={2.2} />}
          </ActionIcon>
        ) : undefined
      }
      rightSectionWidth={44}
      rightSectionPointerEvents="all"
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          if (!flat.length || batch) return;
          e.preventDefault();
          const last = flat.length - 1;
          // Away from the field — into the list (a phone's is above the field: ↑), back towards it — past the nearest row, the field.
          const into = phone ? e.key === 'ArrowUp' : e.key === 'ArrowDown';
          setCursor((c) => (into ? (c < 0 ? (phone ? last : 0) : phone ? Math.max(0, c - 1) : Math.min(last, c + 1)) : c < 0 ? -1 : phone ? (c >= last ? -1 : c + 1) : c - 1));
          return;
        }
        // Escape: what is typed (or the pasted list, or the row marked) goes first; the sheet — only once there is nothing
        // (ui/escapeTop.ts closes it then).
        if (e.key === 'Escape' && (q || batch || cursor >= 0)) {
          e.preventDefault();
          if (batch) setBatch(null);
          else if (cursor >= 0) setCursor(-1);
          else setQ('');
          return;
        }
        if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
        e.preventDefault();
        if (batch) addBatch(batch);
        else void addTarget();
      }}
    />
  );

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={
        <span className="qa-title">
          {added.length ? t('qa.addedN', { n: added.length }) : t('qa.title')}
          {heardTalk.can && <RecButton since={heardTalk.since} after={heardTalk.after} onTap={recTap} />}
        </span>
      }
      classNames={{ content: 'sheet-grouped qa-sheet' }}
      // A PC: a palette, as the search one (Ctrl K) — hung from one place, the field never moves as the list grows or goes.
      centered={phone ? undefined : false}
      yOffset={phone ? undefined : '10vh'}
    >
      {/* A phone: the field by the keyboard, the row by it, the list on them, what was added at the top. A PC: the field at the top,
          as a palette — Tab goes from it to the row by it, then the list. */}
      <div className="qa-body">{phone ? [where, strip, list, slot, fieldEl] : [where, fieldEl, slot, list, strip]}</div>
    </Modal>
  );
}

/** v1.73: a service's own price in its row (with VAT, as the line will show it) — what a tap puts; where from, on the line after it. */
function SvcPriceCell({ p, gross }: { p?: ServicePrice; gross: (p: ServicePrice) => number }) {
  if (!p) return null;
  return (
    <Text span className="qa-price tnum" data-svc-price={p.from}>
      <Money fils={gross(p)} />
    </Text>
  );
}

/**
 * v1.62: the talk recorded while lines are added. v1.93: only by its button. The line-items rework (18/12): its states said on it —
 * off (a quiet microphone, no red), recording (the red time and a stop — red only now), being kept, kept, the microphone refused.
 * Its taps keep the field's focus (and the keyboard).
 */
function RecButton({ since, after, onTap }: { since?: number; after?: LinesRecAfter; onTap: () => void }) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [since]);
  if (since)
    return (
      <button type="button" className="qa-rec qa-rec-btn tnum tap" data-qa-rec data-on aria-label={t('qa.recStop')} title={t('qa.recStop')} onMouseDown={keep} onClick={onTap}>
        {clock((Math.max(since, now) - since) / 1000)}
        <IconPlayerStopFilled size={12} aria-hidden />
      </button>
    );
  return (
    <button type="button" className="qa-rec-btn qa-rec-off tap" data-qa-rec-start data-after={after} aria-label={t('qa.recStart')} title={t('qa.recStart')} onMouseDown={keep} onClick={onTap}>
      <IconMicrophone size={14} stroke={2.2} aria-hidden />
      {after === 'saving' ? t('qa.recSaving') : after === 'saved' ? t('qa.recSaved') : after === 'error' ? t('qa.micNoShort') : t('qa.rec')}
    </button>
  );
}
