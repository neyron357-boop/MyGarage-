import { waTarget } from '../../domain/supplierWa';
import { askedFor, notAskedYet, type AskedBefore } from '../../domain/askedBefore';
import { askWord, firstAnswerAt, nextToAsk, partsToAsk, shopPrice, usualReply, type AskWord } from '../../domain/askPick';
import { anyCountryPart } from '../../domain/carOrigin';
import { mostOrdered, soldForMake } from '../../domain/oftenOrdered';
import { countLines, narrowRequest, requestParts } from '../../domain/requestEdit';
import { garageSigner } from '../../domain/signature';
import { resolveMany, resolveSupplierWa } from '../../services/supplierWa';
import { formatPhone, normalizePhone } from '../../domain/phone';
import { shortSupplier } from '../../domain/suppliers';
import { ActionIcon, Button, Group, Modal, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconBrandWhatsapp, IconCheck, IconCircle, IconCircleCheckFilled, IconClock, IconSend, IconStarFilled } from '@tabler/icons-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { itemTitle } from '../../domain/items';
import { formatAed } from '../../domain/money';
import { shownStars, type Ranked, type SupplierKnow, type Why } from '../../domain/supplierRank';
import { withAiPicks, type AiPicks } from '../../domain/supplierAi';
import { aiOn } from '../../services/ai';
import { aiPickKey, aiPicksKept, aiPickSuppliers } from '../../services/supplierAi';
import { AiMark, useAiWorking } from '../ai/Ai';
import { partsType } from '../../domain/supplierTidy';
import type { OrderItem, Supplier } from '../../domain/types';
import { searchDigits } from '../../domain/whatsapp';
import { partPhotos, partsRequestText, whatsappUrl } from '../../services/messages';
import { NBSP } from '../../domain/nbsp';
import type { OrderBundle } from '../../services/orders';
import { JOB_SUPPLIER_TABLES, suppliersForJob } from '../../services/supplierRank';
import { wholeTable } from '../../services/tableCache';
import { stockForJob } from '../../services/stock';
import { useCalmQuery } from '../../ui/calmQuery';
import { askNamed, askSuppliers, recordLinkAsk } from '../../services/waAsk';
import { waReady } from '../../services/whatsapp';
import { dayShort, dubaiDate, dubaiTime, dueShort, hoursBetween, shortDuration } from '../../domain/dates';
import { LazySheet } from '../../ui/lazy';
import { useLongPress } from '../../ui/longPress';
import { SendLaterSheet } from './SendLater';
import { SearchField } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useLang, useSettings } from '../../ui/hooks';
import { waAutoOf } from '../../domain/waAuto';
import { useMoreRows } from '../../ui/moreRows';
import { useWaSel } from '../../ui/waSel';
import { replyTime } from '../whatsapp/WaParts';
import { AskFace, AskQuick, AskWords } from './AskQuick';
import { useAsked } from './useAsked';

/*
 * «Поставщики» under a job's lines (v0.82, the owner's notes 24/11: «убрать полностью эту капсулу и весь его модуль»; «кнопку
 * Поставщики и быструю отправку им: нажал — открылось окно со списками подходящих поставщиков, выбрал несколько и нажал
 * отправить — сразу отправляются им по WhatsApp; сначала выбрать несколько деталей из списка или все; без схем; можно
 * заменить кнопку Копировать»). One sheet in place of the job's suppliers' screen:
 *  - the parts — those still to buy picked at first (else all), a tap each, «Все»;
 *  - the suppliers that fit (services/supplierRank.ts: on this job, bought for this make, sold such a part, the stars…),
 *    the best first, a search for any other; those taken off the list are not offered;
 *  - «Отправить · N» — the list (no diagrams) to each picked one through the garage's WhatsApp, one after another
 *    (services/waAsk.ts `askSuppliers`: their answers are read into the lines' offers as before). The pick and the tap are
 *    the person's own sending — nothing goes by itself. Without the garage's WhatsApp: each one's chat by a link with
 *    the list, and «Скопировать».
 * v0.91 (the owner's notes #74–#75 and his words): every supplier — the base's and those only in WhatsApp (a chat with the
 * status «Поставщик») — the best first (how they answer the garage's requests on WhatsApp, the makes they answered for),
 * drawn as the list is scrolled; the search goes through all of them (name, number, makes); each with its WhatsApp picture
 * («лого поставщиков, так часто сразу узнаю»); «Отправить» stays above the rows.
 */

/**
 * A supplier's stars, as a pill (the suppliers' list and this sheet): the manager's own; v0.91 — else those its WhatsApp
 * answers earned (`know`), paler.
 */
export function StarsPill({ s, know }: { s: Pick<Supplier, 'reliability'>; know?: SupplierKnow }) {
  const stars = shownStars(s, know);
  if (!stars) return null;
  return (
    <span className="stars-pill tnum" data-auto={stars.auto || undefined} aria-label={`★ ${stars.n}`}>
      <IconStarFilled size={12} aria-hidden />
      {stars.n}
    </span>
  );
}

/**
 * v1.157 (the owner, 01/01: «Номер 32 вариант 2» — «Одна кнопка»): it opens low — «Спросить цену»: the parts nobody named a price of, the best
 * three not asked about them, when the first answer is to be waited for, «По очереди · 3» (AskQuick.tsx; the rules — domain/askPick.ts). «Другие»
 * is the whole window of before: every part, every supplier, each one asked with what it said. The whole window at once when there is
 * nothing to choose in the low one: no WhatsApp of the garage here (each one's chat by its link), every part priced, everybody asked.
 * `draft` (v1.118, №137) — opened on the manager's draft: only its parts are asked about; else the job's, never the draft's.
 * `part` — opened on one line (its swipe): about it alone.
 */
export function SupplierAskSheet({ b, opened, onClose, draft = false, part }: { b: OrderBundle; opened: boolean; onClose: () => void; draft?: boolean; part?: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  // (v1.108: calm, from the tables as they are kept — the WhatsApp of eight of them is looked up while the list is scrolled, each word of it
  // put a thousand suppliers in order anew)
  const data = useCalmQuery(JOB_SUPPLIER_TABLES, () => (opened ? suppliersForJob(b.order.id, lang, wholeTable, draft) : Promise.resolve(undefined)), [b.order.id, lang, opened, draft], 1000);
  // v1.24: the parts the garage's own shelf has — not picked at first (not to ask for what is here), said on their row
  const shelf = useCalmQuery(['stock', 'items'], () => (opened ? stockForJob(b.order.id) : Promise.resolve(undefined)), [b.order.id, opened], 800);
  const canSend = useWaSel(waReady);
  const { run, busy } = useAction({ exclusive: true });
  const [parts, setParts] = useState<Set<string> | null>(null);
  const [who, setWho] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState('');
  // The low sheet: the three it chose (none yet — being chosen), and «Другие» — the whole window.
  const [trio, setTrio] = useState<string[] | null>(null);
  // (over the others in the whole window — not once he touched it: its rows stay where they are)
  const [lead, setLead] = useState<string[]>([]);
  const [all, setAll] = useState(false);
  // His own words of the request, and the parts they were put right for.
  const [edit, setEdit] = useState<{ text: string; ids: string[]; photos: boolean } | null>(null);
  // v1.10 (the owner: «отправка не сразу, а по очередности… если поставщик не отвечает — следующему… если нет в наличии —
  // следующему»): two or more picked — asked in turn by default (the choice kept on this device), in the order picked.
  const [inTurn, setInTurn] = useState(() => globalThis.localStorage?.getItem('mygarage.ask.turns') !== '0');
  const pickTurn = (v: boolean) => {
    setInTurn(v);
    haptic('selection');
    try {
      globalThis.localStorage?.setItem('mygarage.ask.turns', v ? '1' : '0');
    } catch {
      // kept for this time only
    }
  };
  const settings = useSettings();
  const turnMin = waAutoOf(settings?.waAuto).ask.turnMin;
  // a server that does not keep a queue yet (not restarted since v1.10): all at once, as before
  const turnsOk = useWaSel((st) => !!st.status?.turns);
  // Those the sheet picked by itself (v1.18.7, stress audit Е11): the manager's own picks go first in the queue, before them.
  const autoPicked = useRef(new Set<string>());
  // v1.47 (the owner: «сверхумный подбор используя ИИ мастерской, самыми первыми чтобы максимально подходящие»): the AI's picks
  // (domain/supplierAi.ts) — kept on this device for the job and its parts, else asked once the rules' list is there. An answer
  // that comes after the manager touched the list (picked, searched) does not move the rows under his finger: the next opening
  // shows it.
  const [aiPicks, setAiPicks] = useState<AiPicks | null>(null);
  const aiAsked = useRef(false);
  const touched = useRef(false);
  // (a face touched in the low sheet moves no row of the whole list: the AI's order may still come into it)
  const listTouched = useRef(false);
  const openGen = useRef(0);
  // (before it is painted: not a frame of what stood in it the last time)
  useLayoutEffect(() => {
    if (!opened) return;
    openGen.current++;
    setParts(null);
    setWho(new Set());
    autoPicked.current = new Set();
    setQuery('');
    setNoPhotos(false);
    setTrio(null);
    setLead([]);
    setAll(false);
    setEdit(null);
    setAiPicks(null);
    aiAsked.current = false;
    touched.current = false;
    listTouched.current = false;
  }, [opened]);
  const aiBusy = useAiWorking(aiPickKey(b.order.id));
  // v1.166 (№7): the three of the low sheet are those ordered from most — the AI only orders the whole window, and is asked when it is open.
  // (the whole one opens at once with nobody or nothing to choose — `quick` below)
  const whole = all || !canSend || (!!trio && (!trio.length || !parts?.size));
  useEffect(() => {
    if (!opened || !data || !whole || aiAsked.current) return;
    aiAsked.current = true;
    const every = data.partLines;
    const open = every.filter((i) => !i.procurementStatus || i.procurementStatus === 'needed');
    const job = { make: data.vehicle?.make, model: data.vehicle?.model, year: data.vehicle?.year, parts: (open.length ? open : every).map((i) => itemTitle(i, 'en')).filter(Boolean) };
    const kept = aiPicksKept(b.order.id, job, lang);
    if (kept) return setAiPicks(kept);
    if (!job.parts.length || !aiOn()) return;
    const gen = openGen.current;
    void aiPickSuppliers(b.order.id, data.parts, job, lang).then((p) => {
      if (p && gen === openGen.current && !listTouched.current) setAiPicks(p);
    });
  }, [opened, data, whole, b.order.id, lang]);
  // The rules' order with the AI's picks first (v1.47).
  const ranked = useMemo(() => withAiPicks(data?.parts ?? [], aiPicks), [data, aiPicks]);
  const lines = data?.partLines ?? [];
  // By themselves — those no shop has named a price of (v1.157; before it — every one not bought yet).
  const wanted = partsToAsk(lines, { onShelf: (i) => !!shelf?.has(i), only: part });
  const picked = parts ?? new Set(wanted.map((i) => i.id));
  const asked = lines.filter((i) => picked.has(i.id));
  // v1.09 (the owner: «забыл, каким поставщикам отправил, чтобы им ещё раз не отправить дублированно»): who was already
  // asked on this job — sent, waiting in «Проверить и отправить», to go later; a request that never went is not asked.
  const prior = useAsked(b, opened);
  const beforeOf = (r: Ranked): AskedBefore | undefined => (prior.length ? askedFor(prior, r.supplier.id, r.chat ? r.chat.replace(/@.*/, '') : (waTarget(r.supplier).to ?? r.supplier.whatsapp ?? r.supplier.phone)) : undefined);
  // asked about every part picked: a pick is a request again, on purpose
  const isFull = (r: Ranked) => {
    const was = beforeOf(r);
    return !!was && notAskedYet(was, asked).length === 0;
  };
  // design/calm (the owner's series 5: one «Начать», the app takes the best ones), v1.157 (№32) — a job asked about before too: three not
  // asked about these parts, ready as the sheet opens; the tap is the manager's. v1.166 (№7: «3 самых часто заказываемых») — those the garage
  // orders from most (domain/oftenOrdered.ts). Chosen once: a later word moves nobody under his finger.
  useEffect(() => {
    if (!opened || !data || !shelf || trio) return;
    const number = (r: Ranked) => !!r.supplier.phone && waTarget(r.supplier).state !== 'none';
    const make = data.vehicle?.make;
    const any = asked.length > 0 && asked.every((i) => anyCountryPart(itemTitle(i, 'en')));
    const best3 = nextToAsk(mostOrdered(data.parts, data.ordered, any ? undefined : make), asked, { before: beforeOf, reachable: number, sells: (r) => any || soldForMake(r, make) }).map((r) => r.supplier.id);
    setTrio(best3);
    if (!touched.current && canSend) setLead(best3);
    setParts(new Set(asked.map((i) => i.id)));
    autoPicked.current = new Set(best3);
    // v1.08: the WhatsApp of those at the top made sure of in the background (one at a time) — the rows say it as it comes
    const base = (id: string) => !id.startsWith('wa:');
    void resolveMany([...best3, ...data.parts.filter((r) => r.supplier.mark !== 'off').slice(0, 6).map((r) => r.supplier.id)].filter(base), 8).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, data, shelf, trio]);
  // (picked while the garage's WhatsApp is here — it may come a moment after the sheet; picked or searched already in the whole window — his)
  // No WhatsApp here — only those who sold such a part for this very model, as before.
  const sold3 = useMemo(() => (trio ?? []).filter((id) => ranked.some((r) => r.supplier.id === id && r.why.some((w) => w.kind === 'sold' && !!w.model))).join(), [trio, ranked]);
  useEffect(() => {
    if (opened && trio && !touched.current) setWho(new Set(canSend ? trio : sold3.split(',').filter(Boolean)));
  }, [opened, canSend, trio, sold3]);
  // Sellers of parts, the manager's «off» ones left out — all of them, the best first; the search finds any of them. v1.09:
  // those already asked on this job — their own group above, «Уже спрошены».
  const everyone = useMemo(() => ranked.filter((r) => r.supplier.mark !== 'off'), [ranked]);
  const askedRows = useMemo(
    () =>
      prior.length
        ? everyone
            .flatMap((r) => {
              const was = beforeOf(r);
              // (asked about other parts only — he may be asked about these: among the others, v1.157)
              return was && (!asked.length || notAskedYet(was, asked).length < asked.length) ? [{ r, at: was.at ?? '' }] : [];
            })
            .sort((a, b) => b.at.localeCompare(a.at))
            .map((x) => x.r)
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [everyone, prior, asked.map((i) => i.id).join()]);
  // (the three the sheet chose — over the others: seen at once)
  const sellers = useMemo(() => {
    const free = askedRows.length ? everyone.filter((r) => !askedRows.includes(r)) : everyone;
    return lead.length ? [...lead.map((id) => free.find((r) => r.supplier.id === id)).filter((r): r is Ranked => !!r), ...free.filter((r) => !lead.includes(r.supplier.id))] : free;
  }, [everyone, askedRows, lead]);
  const q = query.trim().toLowerCase();
  const qDigits = /\p{L}/u.test(q) ? '' : searchDigits(q);
  // v1.98 (note #86): those whose cards say they are not for this car's make — never in the list, its best three or the AI's;
  // searched for by name — at the end of what is found, the reason said (asked on purpose, it is the manager's tap)
  const notFor = useMemo(() => (data?.notFor ?? []).filter((r) => r.supplier.mark !== 'off'), [data]);
  const anyone = useMemo(() => [...everyone, ...notFor], [everyone, notFor]);
  const found = useMemo(() => {
    if (!q) return sellers;
    const hit = (r: Ranked) => {
      const s = r.supplier;
      const words = `${s.name} ${s.nameAr ?? ''} ${(s.makes ?? []).join(' ')} ${(r.know?.makes ?? []).map((m) => m.make).join(' ')}`.toLowerCase();
      return words.includes(q) || (!!qDigits && (s.phone ?? '').replace(/\D/g, '').includes(qDigits));
    };
    return [...everyone.filter(hit), ...notFor.filter(hit)];
  }, [everyone, sellers, notFor, q, qDigits]);
  const { limit, more } = useMoreRows(found.length, `${q}|${opened}`, 14, 0, 10);
  const shown = found.slice(0, limit);
  // First — those who can still be asked, then those asked with what they said, then the rest (v1.157); a search — one list of all it finds.
  const first = q ? [] : shown.slice(0, FIRST);
  const rest = q ? shown : shown.slice(FIRST);
  // The picked ones stay in sight whatever is searched.
  const pickedRows = [...(q ? everyone : sellers), ...notFor].filter((r) => who.has(r.supplier.id) && !shown.includes(r));
  // The best three with a number to write to.
  const best = useMemo(() => (trio ?? []).filter((id) => sellers.some((r) => r.supplier.id === id)), [trio, sellers]);
  // v1.113 (Н8): the picked parts' own photos go with the words, unless taken off — the shop sees which part it is.
  const photos = partPhotos(asked);
  const [noPhotos, setNoPhotos] = useState(false);
  const withPhotos = photos.length > 0 && !noPhotos && canSend;
  const ownText = b.vehicle && asked.length ? partsRequestText(b.vehicle, asked, { photos: withPhotos, from: garageSigner(settings) }) : '';
  // His words hold for the parts they were written for, those taken off since out of the list; others, or the photos on or off — the app's again.
  const mine = edit && edit.photos === withPhotos && asked.every((i) => edit.ids.includes(i.id)) ? edit : undefined;
  const lined = mine && requestParts(mine.text, askNamed(mine.ids.flatMap((id) => lines.find((i) => i.id === id) ?? [])));
  const words = mine && narrowRequest(mine.text, lined?.unclear ? mine.ids : lined!.parts.map((p) => p.id), new Set(asked.map((i) => i.id)));
  const text = words ?? ownText;
  // v1.164.1: a line of his that is no one part — it is named, nothing goes until it is put right.
  const read = words ? requestParts(words, askNamed(asked)) : undefined;
  const unclear = read?.unclear;
  const onWords = (v: string) => setEdit({ text: v, ids: asked.map((i) => i.id), photos: withPhotos });
  const toggle = (set: Set<string>, id: string) => {
    const n = new Set(set);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    haptic('selection');
    return n;
  };
  // The manager's own picks first, then those the sheet picked (Е11).
  const queueOrder = [...[...who].filter((id) => !autoPicked.current.has(id)), ...(trio ?? []).filter((id) => who.has(id))];
  const send = (after?: number) =>
    run(async () => {
      const turns = turnsOk && inTurn && who.size > 1 ? turnMin : undefined;
      const r = await askSuppliers(
        b.order.id,
        // v1.09: one the sheet says was asked about all of them — picked again on purpose
        queueOrder.map((supplierId) => ({ supplierId, again: fullIds.has(supplierId) || undefined })),
        { items: asked, sheets: [], usedFiles: [], photos: withPhotos, after, seen: true, turns, ...(text !== ownText ? { words: text } : {}) },
      );
      haptic(r.asked ? 'success' : 'light');
      // v1.151: nothing went to them — not «отправлено», nobody is «спрошен»; the sheet stays, each row its chat to write in
      if (r.notSent) {
        notifications.show({ color: 'orange', message: t(r.asked ? 'ask.notSentTo' : 'ask.notSentAll', { names: r.notSent.map(shortSupplier).join(', ') }), autoClose: 8000 });
        if (!r.asked) return setLater(false);
      }
      if (r.noNumber.length) notifications.show({ color: 'orange', message: t('ask.noNumber', { names: r.noNumber.join(', ') }) });
      // v1.08: none of their numbers on WhatsApp — not sent to them, said by name
      if (r.noWa.length) notifications.show({ color: 'orange', message: t('ask.noWaFor', { names: r.noWa.map(shortSupplier).join(', ') }), autoClose: 8000 });
      // v1.09: asked on this job already (another card of the same shop, the same chat) — not sent twice
      if (r.already.length) notifications.show({ color: 'orange', message: t('ask.already', { names: r.already.map(shortSupplier).join(', ') }), autoClose: 8000 });
      // v1.10: in turn — the first asked, the next one at its time unless prices come
      if (r.next) {
        const first = anyone.find((x) => x.supplier.id === queueOrder[0])?.supplier.name ?? '';
        notifications.show({ color: 'green', message: t('turns.started', { name: shortSupplier(first), time: dubaiTime(new Date(r.next).toISOString()) }), autoClose: 8000 });
      }
      // Says what really happened (v0.99, audit W28): «Отправлено» only when it went.
      else if (r.asked) notifications.show({ color: 'green', message: after ? t('later.queued', { n: r.asked, time: dubaiTime(new Date(after).toISOString()) }) : r.queued ? t('ask.queuedReview', { n: r.asked }) : t('ask.sent', { n: r.asked }) });
      setLater(false);
      onClose();
    });
  // v0.91.7 (#76): held — «Отправить позже», the time picked; a right click on a PC.
  const [later, setLater] = useState(false);
  const ready = canSend && who.size > 0 && asked.length > 0 && !!text.trim() && !unclear;
  const fullIds = new Set(askedRows.filter(isFull).map((r) => r.supplier.id));
  const hold = useLongPress(() => ready && setLater(true));
  const allOn = lines.length > 0 && asked.length === lines.length;
  // v1.08: picked — its WhatsApp made sure of at once (its other numbers, its invoices'), the row says it
  const [checking, setChecking] = useState<Set<string>>(() => new Set());
  const pick = (r: Ranked) => {
    const id = r.supplier.id;
    touched.current = true;
    if (!quick) listTouched.current = true;
    setWho((w) => toggle(w, id));
    if (who.has(id) || id.startsWith('wa:') || waTarget(r.supplier).state !== 'unknown' || !canSend) return;
    setChecking((c) => new Set(c).add(id));
    void resolveSupplierWa(id)
      .catch(() => undefined)
      .finally(() => setChecking((c) => ((c = new Set(c)), c.delete(id), c)));
  };
  // v1.10: in turn — each picked one its place in the queue (the order picked)
  const turnOrder = canSend && turnsOk && inTurn && who.size > 1;
  const row = (r: Ranked) => {
    const was = beforeOf(r);
    const place = turnOrder && who.has(r.supplier.id) ? queueOrder.indexOf(r.supplier.id) + 1 : undefined;
    return <SupplierPick key={r.supplier.id} r={r} on={who.has(r.supplier.id)} place={place} checking={checking.has(r.supplier.id)} onTap={() => pick(r)} link={!canSend && text.trim() && !unclear ? { text: words ? countLines(words) : text, orderId: b.order.id, items: read ? read.parts.map((p) => asked.find((i) => i.id === p.id)!) : asked } : undefined} before={was} said={was && askWord(was, (id, phone) => id === r.supplier.id || (!!phone && was.phones.includes(phone)), b.items, b.order.asks ?? [])} fresh={was ? notAskedYet(was, asked).length : undefined} of={asked.length} />;
  };
  // The low sheet: while there is something to choose in it (or it is being chosen).
  const open = b.items.filter((i) => i.approvalState !== 'declined');
  const quick = !all && canSend && (trio ? trio.length > 0 && asked.length > 0 : !!part || partsToAsk(open).length > 0);
  const now = useNow(quick && opened);
  const priced = lines.filter((i) => !picked.has(i.id) && shopPrice(i) !== undefined).length;
  const faces = trio?.map((id) => ranked.find((r) => r.supplier.id === id)).filter((r): r is Ranked => !!r);
  const firstAt = firstAnswerAt(
    queueOrder.map((id) => usualReply(ranked.find((r) => r.supplier.id === id)?.know?.seen)),
    now,
    turnOrder ? turnMin : undefined,
  );
  const sendWord = turnOrder ? t('turns.send', { n: who.size }) : who.size > 0 && [...who].every((id) => fullIds.has(id)) ? t('ask.sendAgain', { n: who.size }) : t('ask.send', { n: who.size });
  const sendButton = (
    <Button
      size="lg"
      style={{ flex: 1 }}
      className="hold-button"
      leftSection={<IconSend size={18} />}
      loading={busy}
      disabled={!ready}
      {...hold.handlers}
      onClick={() => {
        if (hold.consumeClick()) return;
        void send();
      }}
      data-ask-send
    >
      {canSend ? sendWord : t('ask.noWa')}
    </Button>
  );
  const laterSheet = <LazySheet opened={later}>{(o) => <SendLaterSheet opened={o} onClose={() => setLater(false)} n={who.size} onPick={(at) => void send(at)} />}</LazySheet>;
  const openAll = () => {
    haptic('selection');
    setAll(true);
    // (the same window grows: its list from the top)
    requestAnimationFrame(() => document.querySelector('.ask-sheet .mantine-Modal-body')?.scrollTo({ top: 0 }));
  };
  const said = unclear && (
    <span className="ask-unclear" role="status" data-ask-unclear>
      {t('ask.unclear', { line: unclear })}
    </span>
  );
  if (quick)
    return (
      <Modal opened={opened} onClose={onClose} title={t('ask.quickTitle')} classNames={{ content: 'sheet-grouped ask-sheet' }}>
        <AskQuick
          parts={asked}
          lang={b.order.docLanguage}
          note={[!part && priced ? t('ask.restPriced', { count: priced }) : '', withPhotos ? t('ask.withPhotos', { n: photos.length }) : ''].filter(Boolean).join(' · ')}
          faces={faces}
          on={who}
          onFace={pick}
          text={text}
          onWords={onWords}
          unclear={said}
          onMore={openAll}
        />
        <div className="ask-quick-wait" aria-live="polite">
          {trio && firstAt !== undefined && <span data-ask-first={new Date(firstAt).toISOString()}>{t('ask.firstAt', { time: whenSoon(firstAt, now, lang) })}</span>}
          {turnOrder && <span data-ask-next>{t('ask.silentNext', { min: turnMin })}</span>}
        </div>
        <div className="sheet-footer ask-quick-foot">
          {sendButton}
          <Button size="lg" variant="light" color="gray" onClick={openAll} data-ask-more>
            {t('ask.others')}
          </Button>
        </div>
        {laterSheet}
      </Modal>
    );
  return (
    <Modal opened={opened} onClose={onClose} title={t('ask.title')} classNames={{ content: 'sheet-grouped ask-sheet' }}>
      <Stack gap="md" data-ask-all-window>
        <div>
          <Group justify="space-between" wrap="nowrap" mih={44}>
            <div className="group-title" style={{ margin: 0 }}>
              {t('ask.parts')} <span className="count">{asked.length}</span>
            </div>
            {!allOn && lines.length > 1 && (
              <Button variant="subtle" size="compact-md" h={44} onClick={() => (setParts(new Set(lines.map((i) => i.id))), haptic('selection'))} data-ask-all>
                {t('job.pickAll')}
              </Button>
            )}
          </Group>
          <div className="ios-group">
            {lines.map((i) => (
              <PartPick key={i.id} i={i} lang={b.order.docLanguage} on={picked.has(i.id)} onTap={() => setParts(toggle(picked, i.id))} inStock={shelf?.get(i.id)?.[0]?.left} />
            ))}
            {!lines.length && (
              <Text c="dimmed" p="md" size="sm">
                {t('ask.noParts')}
              </Text>
            )}
          </div>
        </div>
        <div>
          <Group justify="space-between" wrap="nowrap" mih={44}>
            <div className="group-title" style={{ margin: 0 }}>
              {t('ask.who')}
              {who.size > 0 && <> <span className="count">{who.size}</span></>}
              {/* v1.47: the garage's AI weighing the suppliers for this request */}
              {aiBusy && (
                <span className="ask-ai-busy fade-enter" data-ask-ai-busy>
                  <AiMark size={16} busy />
                  {t('ask.aiPicking')}
                </span>
              )}
            </div>
            {/* The best for this car and parts, one tap (v0.99, audit W29) — while they are not the ones picked. */}
            {best.length > 1 && !best.every((id) => who.has(id)) && (
              <Button variant="subtle" size="compact-md" h={44} onClick={() => ((touched.current = listTouched.current = true), setWho(new Set(best)), haptic('selection'))} data-ask-best>
                {t('ask.best', { n: best.length })}
              </Button>
            )}
          </Group>
          <SearchField value={query} onChange={(v) => ((touched.current = listTouched.current = true), setQuery(v))} placeholder={t('ask.search')} />
          {(pickedRows.length > 0 || first.length > 0) && (
            <div className="ios-group" style={{ marginTop: 8 }} data-ask-free>
              {pickedRows.map(row)}
              {first.map(row)}
            </div>
          )}
          {/* v1.09: already asked on this job — what each said (v1.157); picked again, the row says it goes again */}
          {!q && askedRows.length > 0 && (
            <div className="ios-group ask-asked" style={{ marginTop: 8 }} data-ask-asked>
              <div className="ask-asked-head">
                {t('ask.asked')} <span className="count">{askedRows.length}</span>
              </div>
              {askedRows.map(row)}
            </div>
          )}
          {(rest.length > 0 || limit < found.length) && (
            <div className="ios-group" style={{ marginTop: 8 }}>
              {rest.map(row)}
              {more()}
            </div>
          )}
          {!shown.length && !pickedRows.length && (!!q || !askedRows.length) && (
            <div className="ios-group" style={{ marginTop: 8 }}>
              <Text c="dimmed" p="md" size="sm">
                {t('ask.noSuppliers')}
              </Text>
            </div>
          )}
        </div>
        <div className="sheet-footer">
          {/* The words that go (v0.99, audit W28/W29): seen here, so «Отправить» is the tap that sends them; v1.157 — put right here. */}
          {ownText && (
            <details className="ask-text" data-ask-text>
              <summary>{t('ask.textTitle')}</summary>
              <AskWords text={text} onWords={onWords} />
            </details>
          )}
          {said}
          {canSend && photos.length > 0 && (
            <div className="ask-mode-chips ask-photos">
              <button type="button" className="chip" aria-pressed={withPhotos} data-active={withPhotos} onClick={() => (setNoPhotos((x) => !x), haptic('selection'))} data-ask-photos>
                {withPhotos && <IconCheck size={15} stroke={2.6} aria-hidden />}
                {t('ask.photos', { n: photos.length })}
              </button>
            </div>
          )}
          {/* v1.10: two or more picked — in turn (the next one if the one before is silent or has nothing) or all at once */}
          {canSend && turnsOk && who.size > 1 && (
            <div className="ask-mode" data-ask-mode>
              <div className="ask-mode-chips" role="radiogroup" aria-label={t('turns.mode')}>
                <button type="button" className="chip" role="radio" aria-checked={inTurn} data-active={inTurn} onClick={() => pickTurn(true)} data-ask-turns-on>
                  {t('turns.inTurn', { min: turnMin })}
                </button>
                <button type="button" className="chip" role="radio" aria-checked={!inTurn} data-active={!inTurn} onClick={() => pickTurn(false)} data-ask-turns-off>
                  {t('turns.allAtOnce')}
                </button>
              </div>
            </div>
          )}
          {/* Whom it goes to — faces and names, in order (v1.157); in turn (series 5) — each one's place and when. */}
          {who.size > 0 && (
            <ol className="ask-queue" data-ask-queue={turnOrder || undefined} data-ask-to={!turnOrder || undefined}>
              {queueOrder.map((id, n) => {
                const r = anyone.find((x) => x.supplier.id === id);
                return (
                  <li key={id}>
                    {turnOrder && <span className="ask-queue-n tnum">{n + 1}</span>}
                    {r && <AskFace r={r} size={24} />}
                    <span className="ask-queue-who">{shortSupplier(r?.supplier.name ?? '')}</span>
                    {turnOrder && <span className="ask-queue-when">{n === 0 ? t('turns.now') : n === 1 ? t('turns.inMin', { min: turnMin }) : t('turns.then')}</span>}
                  </li>
                );
              })}
            </ol>
          )}
          <Group gap={8} wrap="nowrap">
            {sendButton}
            {/* «Отправить позже» in sight (v0.99, audit W29): it was only a long press. */}
            {canSend && (
              <ActionIcon size={48} radius="xl" variant="light" aria-label={t('later.title')} disabled={!ready} onClick={() => setLater(true)} data-ask-later>
                <IconClock size={20} />
              </ActionIcon>
            )}
          </Group>
        </div>
        {laterSheet}
      </Stack>
    </Modal>
  );
}

/** How many of those not asked yet stand over «Уже спрошены». */
const FIRST = 5;

/** «11:26» today, «завтра 09:05» another day. */
const whenSoon = (at: number, now: number, lang: 'ru' | 'en') => {
  const iso = new Date(at).toISOString();
  const today = new Date(now).toISOString();
  return dubaiDate(iso) === dubaiDate(today) ? dubaiTime(iso) : dueShort(iso, lang, today);
};

/** The clock for what is said of the next minutes, looked at twice a minute while `on`. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [on]);
  return now;
}

/** A part to ask about: a tap — in or out; why it is not in by itself: its price, bought already, on the garage's shelf. */
function PartPick({ i, lang, on, onTap, inStock }: { i: OrderItem; lang: 'en' | 'ru'; on: boolean; onTap: () => void; inStock?: number }) {
  const { t } = useTranslation();
  const price = shopPrice(i);
  const got = !!i.procurementStatus && i.procurementStatus !== 'needed';
  return (
    <button type="button" className="ask-row" aria-pressed={on} onClick={onTap} data-ask-part={i.id}>
      {on ? <IconCircleCheckFilled size={22} className="ask-check" data-on aria-hidden /> : <IconCircle size={22} stroke={1.6} className="ask-check" aria-hidden />}
      <span className="ask-row-name">{itemTitle(i, lang)}</span>
      {i.qty !== 1 && <span className="ask-row-note tnum">× {i.qty}</span>}
      {!!inStock && (
        <span className="ask-row-note ask-in-stock tnum" data-in-stock>
          {t('stock.inStock')} · {t('stock.pcs', { n: inStock })}
        </span>
      )}
      {got ? <span className="ask-row-note" data-ask-bought>{t('ask.bought')}</span> : price !== undefined && <span className="ask-row-note tnum" data-ask-price>{formatAed(price, lang, false)}</span>}
    </button>
  );
}

/** Why a supplier is where it is, in a few words: on this job, its make (answered for, said by the AI), how fast it answers. */
function whyWords(r: Ranked, t: (k: string, o?: Record<string, unknown>) => string): string {
  const s = r.supplier;
  const out: string[] = [];
  // (v1.157, №32: no «Главный · На этом заказе · Kia» — they stand here for that; said is what tells one from another)
  // v1.05.1: bought from it before — this part for this very model (its last price), or such a part.
  const sold = r.why.find((w): w is Extract<Why, { kind: 'sold' }> => w.kind === 'sold');
  if (sold?.model) out.push([t('ask.soldFor', { part: sold.part, model: sold.model }), sold.fils ? formatAed(sold.fils) : ''].filter(Boolean).join(' · '));
  // v1.06: for this make (no model said on its invoice, or another model of it)
  else if (sold?.make) out.push([t('ask.soldFor', { part: sold.part, model: sold.make }), sold.fils ? formatAed(sold.fils) : ''].filter(Boolean).join(' · '));
  else if (sold) out.push(t('ask.sold', { part: sold.part }));
  const make = r.why.some((w) => w.kind === 'make' || w.kind === 'answers' || w.kind === 'aiMake' || w.kind === 'boughtFor');
  // v1.15: it deals with the parts of the car's country («Корейские») — said when no make of it is
  const origin = r.why.find((w): w is Extract<Why, { kind: 'origin' }> => w.kind === 'origin');
  if (origin && !make) out.push(t(`suppliers.origin.${origin.origin}`));
  const seen = r.know?.seen;
  if (seen?.replyMin !== undefined && seen.answered >= 2) out.push(t('ask.replies', { time: replyTime(t, seen.replyMin) }));
  if (partsType(s) === 'used') out.push(t('ask.used'));
  // v1.06: how much the garage bought from it — its invoices said in so many words («12 инвойсов»)
  if (r.use.papers) out.push(`${r.use.papers} ${t('papers.papersWord', { count: r.use.papers })}`);
  if (r.use.jobs && out.length < 3) out.push(t('suppliers.jobs', { count: r.use.jobs }));
  return out.slice(0, 4).join(' · ');
}

/** v1.19.9: its «нет в наличии» lately about one of the job's parts for this car (domain/saidNo.ts). */
const saidNoOf = (r: Ranked) => r.why.find((w): w is Extract<Why, { kind: 'saidNo' }> => w.kind === 'saidNo');

function SaidNo({ no }: { no: { part: string; at: string } }) {
  const { t } = useTranslation();
  const d = dayShort(no.at);
  const when = d.word ? t(`common.${d.word}`) : d.text;
  return (
    <span className="ask-row-no" data-ask-no>
      {t('ask.saidNo', { part: no.part, when })}
    </span>
  );
}

/** Where a supplier's WhatsApp stands, in a few words under its name (v1.08). */
function WaState({ s, checking }: { s: Supplier; checking?: boolean }) {
  const { t } = useTranslation();
  const w = waTarget(s);
  if (checking && w.state === 'unknown') return <span className="ask-row-wa" data-wa-state="checking">{t('supWa.checking')}</span>;
  if (w.state === 'ok')
    return (
      <span className="ask-row-wa" data-wa-state="ok">
        <IconBrandWhatsapp size={13} stroke={2} aria-hidden />
        {w.to && w.to !== normalizePhone(s.phone ?? '') ? t('supWa.okOther', { number: formatPhone(w.to) }) : t('supWa.ok')}
      </span>
    );
  if (w.state === 'none')
    return (
      <span className="ask-row-wa" data-wa-state="none">
        {t('supWa.none')}
      </span>
    );
  return null;
}

/**
 * What a supplier asked on this job said (v1.09; v1.157, №32: not one green «ответил» for a price, a «нет» and a question) — its price, «нет в
 * наличии», or how long it is silent; waiting in «Проверить и отправить», going later; asked about some of the parts picked — how many are
 * new to it; picked — what will go: only the new parts, or all of them again (orange).
 */
function AskedState({ before, said, on, fresh, of }: { before: AskedBefore; said?: AskWord; on: boolean; fresh: number; of: number }) {
  const { t } = useTranslation();
  const lang = useLang();
  const d = dayShort(before.at);
  const when = d.word === 'today' ? dubaiTime(before.at) : `${d.word ? t(`common.${d.word}`) : d.text} ${dubaiTime(before.at)}`;
  if (on)
    return (
      <span className="ask-row-asked" data-asked-state={fresh ? 'new' : 'again'}>
        {fresh ? t('ask.onlyNew', { n: fresh }) : t('ask.again')}
      </span>
    );
  const more = fresh && fresh < of ? t('ask.newOf', { n: fresh }) : '';
  const line = (state: string, tone: string | undefined, words: string, rest: string[]) => (
    <span className="ask-row-asked" data-asked-state={state} data-asked-tone={tone}>
      <b>{words}</b>
      {[...rest, more].filter(Boolean).map((w) => ` · ${w.replace(/ /g, NBSP)}`).join('')}
    </span>
  );
  if (before.waiting) return line('asked', undefined, t('ask.inReview'), []);
  if (before.later) return line('asked', undefined, t('ask.goesAt', { when }), []);
  // (about other parts than those picked now)
  if (of && fresh === of) return line('asked', undefined, t('ask.askedOther'), [when]);
  if (!said || said.kind === 'silent') {
    const hours = hoursBetween(before.at);
    // (a few minutes are no silence)
    return hours * 60 < 20 ? line('asked', undefined, t('ask.noAnswer'), [when]) : line('silent', 'quiet', t('ask.silent', { time: shortDuration(hours, lang) }).replace(/ /g, NBSP), []);
  }
  if (said.kind === 'price') {
    const sums = said.fils.slice(0, 3).map((f) => formatAed(f, lang, false));
    return line('answered', 'price', sums.join(' · '), [said.fils.length > 3 ? `+${said.fils.length - 3}` : '', said.no ? t('ask.noOf', { n: said.no }) : '', when]);
  }
  return line('answered', said.kind === 'no' ? 'no' : undefined, t(`ask.word.${said.kind}`), [when]);
}

/**
 * A supplier to ask: its WhatsApp picture (v0.91), a tap — picked; why it fits under its name; the stars (the manager's,
 * else those its answers earned — paler); without the garage's WhatsApp — its chat by a link.
 */
function SupplierPick({ r, on, onTap, link, checking, before, said, fresh, of, place }: { r: Ranked; on: boolean; onTap: () => void; link?: { text: string; orderId: string; items: OrderItem[] }; checking?: boolean; before?: AskedBefore; said?: AskWord; fresh?: number; of?: number; place?: number }) {
  const { t } = useTranslation();
  const s: Supplier = r.supplier;
  // (one asked already: its answer says more than why it is here)
  const why = before && !(of && fresh === of) ? '' : whyWords(r, t);
  const ai = r.why.find((w): w is Extract<Why, { kind: 'ai' }> => w.kind === 'ai');
  const no = saidNoOf(r);
  const notFor = r.why.find((w): w is Extract<Why, { kind: 'notFor' }> => w.kind === 'notFor');
  return (
    <div className="ask-row-wrap">
      <button type="button" className="ask-row" aria-pressed={on} onClick={onTap} data-ask-supplier={s.id} data-ask-chat-only={r.chat ? true : undefined} data-ask-top={r.why.some((w) => w.kind === 'top') || undefined} data-ask-ai={ai ? true : undefined} data-ask-sold={r.why.find((w): w is Extract<Why, { kind: 'sold' }> => w.kind === 'sold')?.model ? 'model' : r.why.find((w): w is Extract<Why, { kind: 'sold' }> => w.kind === 'sold')?.make ? 'make' : undefined}>
        {place ? (
          <span className="ask-place tnum" data-again={(before && !fresh) || undefined} data-ask-place={place} aria-label={String(place)}>
            {place}
          </span>
        ) : on ? (
          <IconCircleCheckFilled size={22} className="ask-check" data-on data-again={(before && !fresh) || undefined} aria-hidden />
        ) : (
          <IconCircle size={22} stroke={1.6} className="ask-check" aria-hidden />
        )}
        <AskFace r={r} size={36} />
        <span className="ask-row-main">
          <span className="ask-row-name supplier-name-text">{s.name}</span>
          {/* v1.47: the garage's AI picked it for this request — its few words */}
          {ai && (
            <span className="ask-row-ai" aria-label={t('ask.aiWhy', { why: ai.words })}>
              <AiMark size={14} />
              {ai.words || t('ask.aiPicked')}
            </span>
          )}
          {why && <span className="ask-row-why">{why}</span>}
          {/* v1.19.9: it said «нет в наличии» about this part for this car lately — orange, low on the list, not picked by itself */}
          {no && said?.kind !== 'no' && <SaidNo no={no} />}
          {/* v1.98 (note #86): its card says it is not for this make — only found by its name, said in orange */}
          {notFor && (
            <span className="ask-row-no" data-ask-not-for={notFor.how}>
              {notFor.how === 'only' ? t('ask.onlyMakes', { makes: (notFor.makes ?? []).join(', ') }) : t('ask.notForMake', { make: notFor.make })}
            </span>
          )}
          {/* v1.08: its WhatsApp — on it (the number it goes to), being checked, or none of its numbers on it */}
          {!r.chat && !before && <WaState s={s} checking={checking} />}
          {before && <AskedState before={before} said={said} on={on} fresh={fresh ?? 0} of={of ?? 0} />}
        </span>
        <StarsPill s={s} know={r.know} />
      </button>
      {link && s.phone && (
        <ActionIcon
          component="a"
          href={whatsappUrl(s.whatsapp ?? s.phone!, link.text)}
          target="_blank"
          rel="noopener"
          size={40}
          radius="xl"
          variant="light"
          color="green"
          aria-label="WhatsApp"
          onClick={() => void recordLinkAsk(link.orderId, s.id, link.items, link.text)}
        >
          <IconBrandWhatsapp size={20} />
        </ActionIcon>
      )}
    </div>
  );
}
