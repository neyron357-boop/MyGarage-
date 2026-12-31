import { waTarget } from '../../domain/supplierWa';
import { askedFor, askedOnJob, notAskedYet, type AskedBefore, type AskOutState } from '../../domain/askedBefore';
import { garageSigner, shortAddress } from '../../domain/signature';
import { placeLinks } from '../../domain/garagePlace';
import { useWaAsks } from '../../services/waConfirm';
import { useOutboxKeys } from '../../services/waOutbox';
import { resolveMany, resolveSupplierWa } from '../../services/supplierWa';
import { formatPhone, normalizePhone } from '../../domain/phone';
import { shortSupplier } from '../../domain/suppliers';
import { ActionIcon, Button, Group, Modal, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconBrandWhatsapp, IconCheck, IconCircle, IconCircleCheckFilled, IconClock, IconRobot, IconSend, IconStarFilled } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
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
import { chatIdOf, searchDigits } from '../../domain/whatsapp';
import { partPhotos, partsRequestText, whatsappUrl } from '../../services/messages';
import { partsAgentPrompt } from '../../domain/partsPrompt';
import { builtIn, vinBuilt } from '../../domain/vin';
import { tidyDetail } from '../../domain/lineDetail';
import type { OrderBundle } from '../../services/orders';
import { JOB_SUPPLIER_TABLES, suppliersForJob } from '../../services/supplierRank';
import { wholeTable } from '../../services/tableCache';
import { stockForJob } from '../../services/stock';
import { useCalmQuery } from '../../ui/calmQuery';
import { askSuppliers, recordLinkAsk } from '../../services/waAsk';
import { waReady } from '../../services/whatsapp';
import { dayShort, dubaiTime } from '../../domain/dates';
import { LazySheet } from '../../ui/lazy';
import { useLongPress } from '../../ui/longPress';
import { SendLaterSheet } from './SendLater';
import { copyText } from '../../ui/clipboard';
import { PersonAvatar, SearchField } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useErrorText, useLang, useSettings } from '../../ui/hooks';
import { waAutoOf } from '../../domain/waAuto';
import { useMoreRows } from '../../ui/moreRows';
import { useWaSel } from '../../ui/waSel';
import { replyTime, WaAvatar } from '../whatsapp/WaParts';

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

/** The first `n` of a list that `fit` — looked for no further. */
function firstOf<T>(list: T[], n: number, fit: (x: T) => boolean): T[] {
  const out: T[] = [];
  for (const x of list) if (fit(x) && out.push(x) === n) break;
  return out;
}

/** `draft` (v1.118, №137) — opened on the manager's draft: only its parts are asked about; else the job's, never the draft's. */
export function SupplierAskSheet({ b, opened, onClose, draft = false }: { b: OrderBundle; opened: boolean; onClose: () => void; draft?: boolean }) {
  const { t } = useTranslation();
  const lang = useLang();
  const errorText = useErrorText();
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
  // Opened: the parts still to buy (else all of them), nobody picked yet.
  const preset = useRef(false);
  // Those the sheet picked by itself (v1.18.7, stress audit Е11): the manager's own picks go first in the queue, before them.
  const autoPicked = useRef(new Set<string>());
  // v1.47 (the owner: «сверхумный подбор используя ИИ мастерской, самыми первыми чтобы максимально подходящие»): the AI's picks
  // (domain/supplierAi.ts) — kept on this device for the job and its parts, else asked once the rules' list is there. An answer
  // that comes after the manager touched the list (picked, searched) does not move the rows under his finger: the next opening
  // shows it.
  const [aiPicks, setAiPicks] = useState<AiPicks | null>(null);
  // Waiting for it (5 s at most) before the sheet picks the best by itself.
  const [aiWait, setAiWait] = useState(false);
  const aiAsked = useRef(false);
  const touched = useRef(false);
  const openGen = useRef(0);
  useEffect(() => {
    if (!opened) return;
    openGen.current++;
    setParts(null);
    setWho(new Set());
    autoPicked.current = new Set();
    setQuery('');
    setNoPhotos(false);
    preset.current = false;
    setAiPicks(null);
    setAiWait(false);
    aiAsked.current = false;
    touched.current = false;
  }, [opened]);
  const aiBusy = useAiWorking(aiPickKey(b.order.id));
  useEffect(() => {
    if (!opened || !data || aiAsked.current) return;
    aiAsked.current = true;
    const all = data.partLines;
    const open = all.filter((i) => !i.procurementStatus || i.procurementStatus === 'needed');
    const job = { make: data.vehicle?.make, model: data.vehicle?.model, year: data.vehicle?.year, parts: (open.length ? open : all).map((i) => itemTitle(i, 'en')).filter(Boolean) };
    const kept = aiPicksKept(b.order.id, job, lang);
    if (kept) {
      setAiPicks(kept);
      return;
    }
    if (!job.parts.length || !aiOn()) return;
    const gen = openGen.current;
    setAiWait(true);
    const stop = setTimeout(() => setAiWait(false), 5000);
    void aiPickSuppliers(b.order.id, data.parts, job, lang)
      .then((p) => {
        if (p && gen === openGen.current && !touched.current) setAiPicks(p);
      })
      .finally(() => {
        clearTimeout(stop);
        if (gen === openGen.current) setAiWait(false);
      });
  }, [opened, data, b.order.id, lang]);
  // v1.05.1 (the owner: «у этого поставщика уже я покупал… сразу же отправлял запрос к этому поставщику»): those who sold
  // this part for this very model are picked at once (three at most, with a number) — «Отправить» is still the manager's tap.
  useEffect(() => {
    if (!opened || !data || preset.current) return;
    preset.current = true;
    // v1.09: not those already asked on this job
    const bought = data.parts.filter((r) => r.supplier.mark !== 'off' && !!r.supplier.phone && !beforeOf(r) && !saidNoOf(r) && r.why.some((w) => w.kind === 'sold' && !!w.model)).slice(0, 3);
    if (bought.length) {
      autoPicked.current = new Set(bought.map((r) => r.supplier.id));
      setWho(new Set(bought.map((r) => r.supplier.id)));
    }
    // v1.08: the WhatsApp of those at the top made sure of in the background (one at a time) — the rows say it as it comes
    const base = (r: Ranked) => !r.supplier.id.startsWith('wa:');
    void resolveMany([...bought.filter(base), ...data.parts.filter((r) => base(r) && r.supplier.mark !== 'off').slice(0, 6)].map((r) => r.supplier.id), 8).catch(() => undefined);
  }, [opened, data]);
  // The rules' order with the AI's picks first (v1.47).
  const ranked = useMemo(() => withAiPicks(data?.parts ?? [], aiPicks), [data, aiPicks]);
  const lines = data?.partLines ?? [];
  const needed = lines.filter((i) => !i.procurementStatus || i.procurementStatus === 'needed');
  const toBuy = needed.filter((i) => !shelf?.has(i.id));
  const picked = parts ?? new Set((toBuy.length ? toBuy : needed.length ? [] : lines).map((i) => i.id));
  const asked = lines.filter((i) => picked.has(i.id));
  // v1.09 (the owner: «забыл, каким поставщикам отправил, чтобы им ещё раз не отправить дублированно»): who was already
  // asked on this job — sent, waiting in «Проверить и отправить», to go later; a request that never went is not asked.
  const waiting = useWaAsks();
  const askKeys = opened ? (b.order.asks ?? []).map((a) => a.key).filter((k): k is string => !!k) : [];
  useOutboxKeys(askKeys);
  const states = useWaSel((st) => askKeys.map((k) => st.outbox[k]?.state).join(','));
  const prior = useMemo(() => {
    const st = states.split(',');
    const faces: Record<string, AskOutState | undefined> = Object.fromEntries(askKeys.map((k, n) => [k, (st[n] || undefined) as AskOutState | undefined]));
    return askedOnJob(b.order.asks ?? [], waiting.flatMap((a) => (a.item.ask?.orderId === b.order.id ? [a.item.ask.ask] : [])), faces);
  }, [b.order.asks, b.order.id, waiting, states]);
  // design/calm (the owner's series 5, «По очереди»: one «Начать», the app takes the best ones): the first request on a job with
  // the garage's WhatsApp and a server that keeps a queue — nobody picked yet, the best three for this car picked, in turn by
  // default. «Начать» is still the manager's tap; asked before on this job — nobody is picked by itself (as before). Its own step:
  // the sellers and WhatsApp's state come at different moments.
  // v1.47: after the AI has had its say (5 s at most), in its order; its answer late and the list not touched — picked again by it.
  const bestDone = useRef(false);
  const bestByAi = useRef(false);
  useEffect(() => {
    if (!opened) {
      bestDone.current = false;
      bestByAi.current = false;
      return;
    }
    const late = bestDone.current && !bestByAi.current && !!aiPicks && !touched.current && [...who].every((id) => autoPicked.current.has(id));
    if ((bestDone.current && !late) || !data || !preset.current || aiWait || !canSend || !turnsOk || prior.length || (who.size && !late)) return;
    bestDone.current = true;
    bestByAi.current = !!aiPicks;
    const best3 = firstOf(ranked, 3, (r) => r.supplier.mark !== 'off' && !!r.supplier.phone && !saidNoOf(r) && waTarget(r.supplier).state !== 'none');
    if (!best3.length) return;
    autoPicked.current = new Set(best3.map((r) => r.supplier.id));
    setWho(new Set(best3.map((r) => r.supplier.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, data, canSend, turnsOk, prior.length, aiWait, aiPicks]);
  const beforeOf = (r: Ranked): AskedBefore | undefined => (prior.length ? askedFor(prior, r.supplier.id, r.chat ? r.chat.replace(/@.*/, '') : (waTarget(r.supplier).to ?? r.supplier.whatsapp ?? r.supplier.phone)) : undefined);
  // asked about every part picked: a pick is a request again, on purpose
  const isFull = (r: Ranked) => {
    const was = beforeOf(r);
    return !!was && notAskedYet(was, asked).length === 0;
  };
  // Sellers of parts, the manager's «off» ones left out — all of them, the best first; the search finds any of them. v1.09:
  // those already asked on this job — their own group above, «Уже спрошены».
  const everyone = useMemo(() => ranked.filter((r) => r.supplier.mark !== 'off'), [ranked]);
  const askedRows = useMemo(
    () =>
      prior.length
        ? everyone
            .flatMap((r) => {
              const was = beforeOf(r);
              return was ? [{ r, at: was.at ?? '' }] : [];
            })
            .sort((a, b) => b.at.localeCompare(a.at))
            .map((x) => x.r)
        : [],
    [everyone, prior]);
  const sellers = useMemo(() => (askedRows.length ? everyone.filter((r) => !askedRows.includes(r)) : everyone), [everyone, askedRows]);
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
    return [...sellers.filter(hit), ...notFor.filter(hit)];
  }, [sellers, notFor, q, qDigits]);
  const { limit, more } = useMoreRows(found.length, `${q}|${opened}`, 14, 0, 10);
  const shown = found.slice(0, limit);
  // The picked ones stay in sight whatever is searched.
  const pickedRows = [...sellers, ...notFor].filter((r) => who.has(r.supplier.id) && !shown.includes(r));
  // The best three with a number to write to.
  const best = useMemo(() => firstOf(sellers, 3, (r) => !!r.supplier.phone && !saidNoOf(r) && waTarget(r.supplier).state !== 'none').map((r) => r.supplier.id), [sellers]);
  // v1.113 (Н8): the picked parts' own photos go with the words, unless taken off — the shop sees which part it is.
  const photos = partPhotos(asked);
  const [noPhotos, setNoPhotos] = useState(false);
  const withPhotos = photos.length > 0 && !noPhotos && canSend;
  const text = b.vehicle && asked.length ? partsRequestText(b.vehicle, asked, { photos: withPhotos, from: garageSigner(settings) }) : '';
  const toggle = (set: Set<string>, id: string) => {
    const n = new Set(set);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    haptic('selection');
    return n;
  };
  // The manager's own picks first, then those the sheet picked (Е11).
  const queueOrder = [...[...who].filter((id) => !autoPicked.current.has(id)), ...[...who].filter((id) => autoPicked.current.has(id))];
  const send = (after?: number) =>
    run(async () => {
      const turns = turnsOk && inTurn && who.size > 1 ? turnMin : undefined;
      const r = await askSuppliers(
        b.order.id,
        // v1.09: one the sheet says was asked about all of them — picked again on purpose
        queueOrder.map((supplierId) => ({ supplierId, again: fullIds.has(supplierId) || undefined })),
        { items: asked, sheets: [], usedFiles: [], photos: withPhotos, after, seen: true, turns },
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
  const ready = canSend && who.size > 0 && asked.length > 0;
  const fullIds = new Set(askedRows.filter(isFull).map((r) => r.supplier.id));
  const hold = useLongPress(() => ready && setLater(true));
  const copy = () =>
    void run(async () => {
      // v1.93: a prompt for an AI agent (the car, the VIN, the parts; EPC, fit by VIN, OEM numbers, diagrams marked, real photos — one
      // PDF in English for the mechanic), not the bare list.
      const v = b.vehicle;
      const prompt = partsAgentPrompt(
        { make: v.make, model: v.model, year: v.year, engine: v.engine, type: v.type, color: v.color, vin: v.vin, built: builtIn(v.vin, v.make) && v.vin ? vinBuilt(v.vin) : undefined },
        asked.map((i) => ({ name: itemTitle(i, 'en'), qty: i.qty, detail: tidyDetail(i.detail), partNumber: i.partNumber })),
        // v1.98 (note #89): where the garage is — the shops nearest to it, ten at most
        settings ? { address: shortAddress(settings.address), map: placeLinks(settings.place?.point, { maps: settings.googleMapsUrl }).google } : {},
      );
      if (!(await copyText(prompt))) throw new Error('copy');
      haptic('light');
      notifications.show({ color: 'green', message: t('job.copiedPrompt') });
    }).catch((e) => notifications.show({ color: 'red', message: errorText(e) }));
  const allOn = lines.length > 0 && asked.length === lines.length;
  // v1.08: picked — its WhatsApp made sure of at once (its other numbers, its invoices'), the row says it
  const [checking, setChecking] = useState<Set<string>>(() => new Set());
  const pick = (r: Ranked) => {
    const id = r.supplier.id;
    touched.current = true;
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
    return <SupplierPick key={r.supplier.id} r={r} on={who.has(r.supplier.id)} place={place} checking={checking.has(r.supplier.id)} onTap={() => pick(r)} link={!canSend && text ? { text, orderId: b.order.id, items: asked } : undefined} before={was} fresh={was ? notAskedYet(was, asked).length : undefined} of={asked.length} />;
  };
  return (
    <Modal opened={opened} onClose={onClose} title={t('ask.title')} classNames={{ content: 'sheet-grouped ask-sheet' }}>
      <Stack gap="md">
        <div>
          <Group justify="space-between" wrap="nowrap" mb={6}>
            <div className="group-title" style={{ margin: 0 }}>
              {t('ask.parts')} <span className="count">{asked.length}</span>
            </div>
            <Button variant="subtle" size="compact-md" onClick={() => (setParts(allOn ? new Set() : new Set(lines.map((i) => i.id))), haptic('selection'))} data-ask-all>
              {allOn ? t('job.pickNone') : t('job.pickAll')}
            </Button>
          </Group>
          <div className="ios-group">
            {lines.map((i) => (
              <PartPick key={i.id} i={i} lang={b.order.docLanguage} on={picked.has(i.id)} onTap={() => setParts(toggle(picked, i.id))} askedBy={prior.filter((e) => e.items.includes(i.id)).length} inStock={shelf?.get(i.id)?.[0]?.left} />
            ))}
            {!lines.length && (
              <Text c="dimmed" p="md" size="sm">
                {t('ask.noParts')}
              </Text>
            )}
          </div>
        </div>
        <div>
          <div className="group-title">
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
          <Group gap={8} wrap="nowrap" mb={8}>
            {/* The best for this car and parts, one tap (v0.99, audit W29). */}
            {best.length > 1 && (
              <button type="button" className="chip" data-active={best.every((id) => who.has(id)) || undefined} onClick={() => ((touched.current = true), setWho(new Set(best)), haptic('selection'))} data-ask-best>
                {t('ask.best', { n: best.length })}
              </button>
            )}
          </Group>
          {/* v1.09: already asked on this job — when, whether it answered; picked again, the row says it goes again */}
          {askedRows.length > 0 && (
            <div className="ios-group ask-asked" style={{ marginBottom: 8 }} data-ask-asked>
              <div className="ask-asked-head">
                {t('ask.asked')} <span className="count">{askedRows.length}</span>
              </div>
              {askedRows.map(row)}
            </div>
          )}
          <SearchField value={query} onChange={(v) => ((touched.current = true), setQuery(v))} placeholder={t('ask.search')} />
          <div className="ios-group" style={{ marginTop: 8 }}>
            {pickedRows.map(row)}
            {shown.map(row)}
            {more()}
            {!shown.length && !pickedRows.length && (!!q || !askedRows.length) && (
              <Text c="dimmed" p="md" size="sm">
                {t('ask.noSuppliers')}
              </Text>
            )}
          </div>
        </div>
        <div className="sheet-footer">
          {/* The words that go (v0.99, audit W28/W29): seen here, so «Отправить» is the tap that sends them. */}
          {canSend && text && (
            <details className="ask-text" data-ask-text>
              <summary>{t('ask.textTitle')}</summary>
              <pre>{text}</pre>
            </details>
          )}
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
              {/* The queue below says it (series 5); the words only while it is not shown. */}
              {inTurn && !turnOrder && <div className="ask-mode-note">{t('turns.note', { min: turnMin })}</div>}
            </div>
          )}
          {/* In turn (series 5): the queue itself — 1 now, 2 in N minutes, then the next; whom, by name. */}
          {turnOrder && (
            <ol className="ask-queue" data-ask-queue>
              {queueOrder.map((id, n) => (
                <li key={id}>
                  <span className="ask-queue-n tnum">{n + 1}</span>
                  <span className="ask-queue-who">{shortSupplier(anyone.find((x) => x.supplier.id === id)?.supplier.name ?? '')}</span>
                  <span className="ask-queue-when">{n === 0 ? t('turns.now') : n === 1 ? t('turns.inMin', { min: turnMin }) : t('turns.then')}</span>
                </li>
              ))}
            </ol>
          )}
          {/* Whom it goes to, by name, in order (Е11: three were picked by the sheet, unseen under the fold). */}
          {who.size > 0 && !turnOrder && (
            <Text size="sm" fw={600} data-ask-to>
              {t('wa.pickTo', { who: queueOrder.map((id) => shortSupplier(anyone.find((x) => x.supplier.id === id)?.supplier.name ?? '')).filter(Boolean).join(', ') })}
            </Text>
          )}
          <Group gap={8} wrap="nowrap">
            <ActionIcon size={48} radius="xl" variant="light" aria-label={t('job.copyPrompt')} disabled={!asked.length} onClick={copy} data-ask-copy data-ask-prompt>
              <IconRobot size={22} />
            </ActionIcon>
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
              {!canSend ? t('ask.noWa') : turnOrder ? t('turns.send', { n: who.size }) : who.size > 0 && [...who].every((id) => fullIds.has(id)) ? t('ask.sendAgain', { n: who.size }) : t('ask.send', { n: who.size })}
            </Button>
            {/* «Отправить позже» in sight (v0.99, audit W29): it was only a long press. */}
            {canSend && (
              <ActionIcon size={48} radius="xl" variant="light" aria-label={t('later.title')} disabled={!ready} onClick={() => setLater(true)} data-ask-later>
                <IconClock size={20} />
              </ActionIcon>
            )}
          </Group>
        </div>
        <LazySheet opened={later}>{(o) => <SendLaterSheet opened={o} onClose={() => setLater(false)} n={who.size} onPick={(at) => void send(at)} />}</LazySheet>
      </Stack>
    </Modal>
  );
}

/** A part to ask about: a tap — in or out; v1.09 — how many suppliers were asked about it on this job. */
function PartPick({ i, lang, on, onTap, askedBy, inStock }: { i: OrderItem; lang: 'en' | 'ru'; on: boolean; onTap: () => void; askedBy?: number; inStock?: number }) {
  const { t } = useTranslation();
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
      {!!askedBy && (
        <span className="ask-row-note tnum" data-asked>
          {t('ask.partAsked', { n: askedBy })}
        </span>
      )}
    </button>
  );
}

/** Why a supplier is where it is, in a few words: on this job, its make (answered for, said by the AI), how fast it answers. */
function whyWords(r: Ranked, t: (k: string, o?: Record<string, unknown>) => string): string {
  const s = r.supplier;
  const out: string[] = [];
  // v0.91.6: one of the garage's main suppliers — said first.
  if (r.why.some((w) => w.kind === 'top')) out.push(t('ask.top'));
  // v1.05.1: bought from it before — this part for this very model (its last price), or such a part.
  const sold = r.why.find((w): w is Extract<Why, { kind: 'sold' }> => w.kind === 'sold');
  if (sold?.model) out.push([t('ask.soldFor', { part: sold.part, model: sold.model }), sold.fils ? formatAed(sold.fils) : ''].filter(Boolean).join(' · '));
  // v1.06: for this make (no model said on its invoice, or another model of it)
  else if (sold?.make) out.push([t('ask.soldFor', { part: sold.part, model: sold.make }), sold.fils ? formatAed(sold.fils) : ''].filter(Boolean).join(' · '));
  else if (sold) out.push(t('ask.sold', { part: sold.part }));
  if (r.why.some((w) => w.kind === 'onJob')) out.push(t('suppliers.why.onJob'));
  const make = r.why.find((w): w is Extract<Why, { kind: 'make' | 'answers' | 'aiMake' | 'boughtFor' }> => w.kind === 'make' || w.kind === 'answers' || w.kind === 'aiMake' || w.kind === 'boughtFor');
  if (make) out.push(make.kind === 'answers' ? t('ask.answersFor', { make: make.make, n: make.n }) : make.make);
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
 * What a supplier was asked on this job (v1.09), under its name: when, whether it answered (or it waits in «Проверить и
 * отправить», or goes later); asked about some of the parts picked — how many; picked — what will go: only the new parts, or
 * all of them again (orange).
 */
function AskedState({ before, on, fresh, of }: { before: AskedBefore; on: boolean; fresh: number; of: number }) {
  const { t } = useTranslation();
  const d = dayShort(before.at);
  const when = d.word === 'today' ? dubaiTime(before.at) : `${d.word ? t(`common.${d.word}`) : d.text} ${dubaiTime(before.at)}`;
  if (on)
    return (
      <span className="ask-row-asked" data-asked-state={fresh ? 'new' : 'again'}>
        {fresh ? t('ask.onlyNew', { n: fresh }) : t('ask.again')}
      </span>
    );
  const state = before.waiting ? t('ask.inReview') : before.later ? t('ask.goesAt', { when }) : before.answered ? t('ask.answered') : t('ask.noAnswer');
  const words = [before.waiting || before.later ? '' : t('ask.askedAt', { when }), state, fresh && fresh < of ? t('ask.newOf', { n: fresh }) : ''].filter(Boolean);
  return (
    <span className="ask-row-asked" data-asked-state={before.answered ? 'answered' : 'asked'}>
      {words.join(' · ')}
    </span>
  );
}

/**
 * A supplier to ask: its WhatsApp picture (v0.91), a tap — picked; why it fits under its name; the stars (the manager's,
 * else those its answers earned — paler); without the garage's WhatsApp — its chat by a link.
 */
function SupplierPick({ r, on, onTap, link, checking, before, fresh, of, place }: { r: Ranked; on: boolean; onTap: () => void; link?: { text: string; orderId: string; items: OrderItem[] }; checking?: boolean; before?: AskedBefore; fresh?: number; of?: number; place?: number }) {
  const { t } = useTranslation();
  const s: Supplier = r.supplier;
  const why = whyWords(r, t);
  const ai = r.why.find((w): w is Extract<Why, { kind: 'ai' }> => w.kind === 'ai');
  const no = saidNoOf(r);
  const notFor = r.why.find((w): w is Extract<Why, { kind: 'notFor' }> => w.kind === 'notFor');
  const chat = r.chat ?? chatIdOf(s.phone);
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
        {chat ? <WaAvatar id={chat} name={s.name} size={36} /> : <PersonAvatar name={s.name} size={36} />}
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
          {no && <SaidNo no={no} />}
          {/* v1.98 (note #86): its card says it is not for this make — only found by its name, said in orange */}
          {notFor && (
            <span className="ask-row-no" data-ask-not-for={notFor.how}>
              {notFor.how === 'only' ? t('ask.onlyMakes', { makes: (notFor.makes ?? []).join(', ') }) : t('ask.notForMake', { make: notFor.make })}
            </span>
          )}
          {/* v1.08: its WhatsApp — on it (the number it goes to), being checked, or none of its numbers on it */}
          {!r.chat && !before && <WaState s={s} checking={checking} />}
          {before && <AskedState before={before} on={on} fresh={fresh ?? 0} of={of ?? 0} />}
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
