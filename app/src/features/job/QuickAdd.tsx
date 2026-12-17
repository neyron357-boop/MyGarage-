import { ActionIcon, Modal, Text, TextInput } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconArrowUp, IconBuildingStore, IconMicrophone, IconPackage, IconPlayerStopFilled, IconPlus, IconSearch, IconSparkles, IconTool, IconX, type Icon } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { lineName } from '../../domain/items';
import { hintsFor } from '../../domain/together';
import type { JobTemplate } from '../../domain/types';
import type { SuggestionSet } from '../../domain/linePrices';
import { formatAed } from '../../domain/money';
import { autoMatches, exactTitle, guessKind, quickMatches, sideOf, typedPrice, type AutoKind } from '../../domain/quickAdd';
import { matchPartName } from '../../domain/partsVocab';
import { isService, servicePatch, servicePriceFor, type ServicePrice } from '../../domain/servicePrice';
import { fromNet, priceFromEntered, rateFor, vatModeOf } from '../../domain/vat';
import { aiAfterLine, aiOn, aiVoiceLines, type SaidLine } from '../../services/ai';
import { addItem, addTemplate, ensureLabourLine } from '../../services/estimate';
import { removeLines, syncStage } from '../../services/flow';
import type { OrderBundle } from '../../services/orders';
import { Money } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useErrorText, useLang } from '../../ui/hooks';
import { useLinesRecording } from '../../ui/linesRecording';
import { canRecord, clock, FOR_AI_BITS, useRecorder } from '../../ui/recorder';
import { forgetSuggestions, type LineKind } from './LineSheet';

/*
 * The quick «＋» sheet of a job (v0.81, the user's brief: «механик диктует — я быстро заполняю список»; «по кнопке
 * «Запчасть» открывать короткое окно с поиском и фокусом в строке; над клавиатурой — «Запчасть», «Работа / Labor»,
 * «Услуга»… касание подсказки сразу добавляет позицию… после добавления очистить строку и оставить фокус… дать сразу
 * отменить; цену на этом шаге вводить необязательно»). One field, the keyboard up all along:
 *  - what was typed before comes up as it is typed (domain/quickAdd.ts — both languages, the dictionary; a part's left and
 *    right side as two lines);
 *  - a tap on one adds it at once — a part and the labour charge without a price (v1.62, the owner: «из шаблона сразу добавляется
 *    ещё и цена, а я ещё актуальную цену не разузнал»): the price is put by «+ Цена», where the history's prices are; a service — at
 *    its own price by the nearest car (v1.73, «Верни автовставку цены только для сервисов… исходя из типа автомобиля и клиента»:
 *    domain/servicePrice.ts — this car, the customer's same model, the same model, the customer's and anyone's same kind of car),
 *    said in its row before the tap and on the job's line after it; «＋ «…»» or the keyboard's key adds what was typed (a service
 *    the same way); a price said («GEAR OIL -- 450», or aloud) wins over all;
 *  - the record button by the title (v1.93: only by a tap — never as the sheet opens) records the talk around — a voice note of
 *    the job when stopped or closed (ui/linesRecording.ts);
 *  - the kind is switched with one tap above the keyboard; the field is cleared and keeps the keyboard for the next;
 *  - what was added stays in sight with × — taken off at once (to the job's bin, as any draft line).
 * The rest of a line (the price, the number, the supplier, photos) — on its row: «+ Цена», its name — its card.
 */

/** v0.91.7: «Авто» first — the kind of each line found as it is typed (domain/quickAdd.ts `guessKind`); the others force it. */
export type QuickKind = LineKind | 'auto';
const KINDS: { kind: QuickKind; icon: Icon; color: string; label: string }[] = [
  { kind: 'auto', icon: IconSparkles, color: 'cobalt', label: 'qa.auto' },
  { kind: 'part', icon: IconPackage, color: 'orange', label: 'job.addPart' },
  { kind: 'labor', icon: IconTool, color: 'blue', label: 'qa.labor' },
  { kind: 'service', icon: IconBuildingStore, color: 'violet', label: 'job.addService' },
];
const KIND_OF: Record<AutoKind, { icon: Icon; color: string; label: string }> = {
  part: { icon: IconPackage, color: 'orange', label: 'job.addPart' },
  labor: { icon: IconTool, color: 'blue', label: 'qa.labor' },
  service: { icon: IconBuildingStore, color: 'violet', label: 'job.addService' },
};

/** A line's kind at its end, in its colour: the symbol and the word (one «Добавить» for every kind, v0.91.7). */
function KindMark({ kind, unsure }: { kind: AutoKind; unsure?: boolean }) {
  const { t } = useTranslation();
  const k = KIND_OF[kind];
  const I = k.icon;
  return (
    <span className="qa-kind-mark" style={{ '--c': `var(--mantine-color-${k.color}-6)` } as React.CSSProperties} data-unsure={unsure || undefined} data-qa-kind={kind}>
      <I size={13} stroke={2.4} aria-hidden />
      {t(k.label)}
    </span>
  );
}

/** Taps on the sheet's buttons keep the field's focus (and the keyboard): a mouse's press does not take it either. */
const keep = (e: React.MouseEvent) => e.preventDefault();

export function QuickAddSheet({ b, kind, opened, onClose, suggestions, group }: { b: OrderBundle; kind: QuickKind; opened: boolean; onClose: () => void; suggestions?: SuggestionSet; /** v1.45 (#40): the group of lines open on the job — the new lines go into it. */ group?: string }) {
  const { t } = useTranslation();
  const uiLang = useLang();
  const { run } = useAction();
  /** The last line being added (its chip is already in sight): × waits for it. */
  const adding = useRef<Promise<unknown>>(Promise.resolve());
  const [mode, setMode] = useState<QuickKind>(kind);
  const [q, setQ] = useState('');
  const [added, setAdded] = useState<{ id: string; title: string; kind?: AutoKind }[]>([]);
  // What the job has already (v0.99, audit З22): its suggestion is marked «уже есть».
  const have = new Set(b.items.filter((i) => i.approvalState !== 'declined' && i.kind !== 'discount').flatMap((i) => [i.titleEn, i.titleRu].filter((x): x is string => !!x).map((x) => x.trim().toUpperCase())));
  const field = useRef<HTMLInputElement>(null);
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
    if (!opened) return;
    setMode(kind);
    setQ('');
    setAdded([]);
  }, [opened, kind]);
  // The field takes the keyboard as the sheet opens (the tap that opened it held it up — ui/keyboard.ts).
  useEffect(() => {
    if (!opened) return;
    const id = requestAnimationFrame(() => field.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(id);
  }, [opened]);
  const focus = () => field.current?.focus({ preventScroll: true });

  const auto = mode === 'auto';
  // Work and services: the labour charges / the rest at first; typing finds any of them (linePrices.ts).
  const set = !suggestions || auto ? undefined : mode === 'part' ? suggestions.part : q.trim() ? suggestions.work : suggestions[mode];
  // «GEAR OIL -- 450» (v0.90, #73): the name is what is before the two hyphens, the number after them — its sale price.
  const said = useMemo(() => typedPrice(q), [q]);
  const query = said.priceFils ? said.name : q;
  // v0.91.7: the spelling put right at once by the parts' dictionary («BRAK PADS» → «BRAKE PADS»); the AI looks later.
  const dict = useMemo(() => (query.trim() ? matchPartName(query) : undefined), [query]);
  const fixedName = dict?.known && dict.changed ? dict.fixed : undefined;
  const autoList = useMemo(() => (auto ? autoMatches(suggestions, query, 8, fixedName) : []), [auto, suggestions, query, fixedName]);
  const matches = useMemo(() => (auto ? autoList.map((m) => m.title) : quickMatches(set, query, 8)), [auto, autoList, set, query]);
  const kindOfMatch = useMemo(() => new Map(autoList.map((m) => [m.title, m.kind])), [autoList]);
  // ↑ ↓ through the suggestions, Enter takes the one marked (v0.99, audit К20: a PC typed and then reached for the mouse).
  const [cursor, setCursor] = useState(-1);
  useEffect(() => setCursor(-1), [query]);
  const exact = auto ? (exactTitle(suggestions?.part, query) ?? exactTitle(suggestions?.work, query)) : exactTitle(set, query);
  const typed = lineName((auto && fixedName ? fixedName : query).trim());
  const typedGuess = useMemo(() => (auto && typed ? guessKind(typed, suggestions, !!dict?.known) : undefined), [auto, typed, suggestions, dict]);
  /** A title's suggestion, from the set it is in. */
  const sugOf = (title: string) => (auto ? (kindOfMatch.get(title) === 'part' ? suggestions?.part : suggestions?.work)?.list.get(title) ?? suggestions?.part.list.get(title) ?? suggestions?.work.list.get(title) : set?.list.get(title));
  const incl = b.settings.pricesIncludeVat;
  /** A price typed after «--», with VAT as the line will show it. */
  const typedGross = (fils: number) => (incl ? fils : fromNet(fils, b.settings.vatRateBp).gross);
  /**
   * v1.73: a service's own price by the nearest car — none for a part or the labour charge. `asPart` — the row above the keyboard
   * or the name says it is a part.
   */
  const svcPrice = (titleEn?: string, titleRu?: string, asPart = false): ServicePrice | undefined => (asPart || !isService('labor', titleEn, titleRu) ? undefined : servicePriceFor(suggestions?.svc, titleEn, titleRu));
  /** As the job's line will show it: per piece, with VAT. */
  const svcGross = (p: ServicePrice) => p.gross ?? fromNet(p.fils, p.rate ?? b.settings.vatRateBp).gross;

  /** `heard` (audit 27/11): a line said aloud — its number and the price said for it. */
  const add = (title: string, forced?: AutoKind, heard?: { qty?: number; priceFils?: number }) => {
    // In the tap: the keyboard stays up for the next one. A line said aloud comes when the AI has heard it — the field is
    // the manager's meanwhile (v1.40.6): what they typed stays, and the focus is not taken out of a tap.
    if (!heard) focus();
    const name = lineName(title.trim());
    if (!name) return;
    const s = sugOf(name);
    // The kind: forced by the row above the keyboard, else the suggestion's own, else what the name says (v0.91.7).
    const guess = forced ? { kind: forced, sure: true } : auto ? (kindOfMatch.has(name) ? { kind: kindOfMatch.get(name)!, sure: true } : guessKind(name, suggestions, matchPartName(name).known)) : undefined;
    const kindNow: AutoKind = guess?.kind ?? (mode === 'auto' ? 'part' : mode);
    if (!heard) setQ('');
    return (adding.current = run(async () => {
      const lineKind = kindNow === 'part' ? 'part' : 'labor';
      // A name of the history keeps both its languages; a typed one goes where its letters belong.
      const titles = s ? { titleRu: s.titleRu || name, titleEn: s.titleEn || name } : /[а-яё]/i.test(name) ? { titleRu: name } : { titleEn: name };
      // A price typed after «--» — the sale price, as «+ Цена» takes it (with VAT or without, as the line's prices are typed).
      // A part's and the labour charge's history price is not taken (v1.62): such a line comes without one until «+ Цена»; a
      // service — its own price by the nearest car (v1.73).
      const own = heard ? heard.priceFils : said.priceFils;
      const vat = vatModeOf(s ? { vatRateBp: s.rate, unitGrossFils: s.gross } : undefined, incl);
      const svc = own ? undefined : svcPrice(titles.titleEn, titles.titleRu, lineKind === 'part');
      const price = own ? { ...priceFromEntered(own, b.settings.vatRateBp, vat), vatRateBp: rateFor(vat, b.settings.vatRateBp) } : svc ? servicePatch(svc) : {};
      const item = await addItem(b.order.id, { kind: lineKind, block: 'A', qty: heard?.qty && heard.qty > 1 ? heard.qty : 1, ...titles, ...price, ...(guess && !guess.sure ? { autoKind: true as const } : {}), ...(group ? { group } : {}) });
      // In sight as soon as it is on the job (v1.40.3, the iPhone recording of 03/12: the line showed 0.13 s after Enter,
      // its chip here 0.43 s — it waited for the labour charge's price, read from the whole history).
      haptic('light');
      setAdded((a) => [...a, { id: item.id, title: name, kind: kindNow }]);
      // A job's first part brings its labour charge (v0.90, #70): last of the lines, named and priced by itself.
      await ensureLabourLine(b.order.id, group);
      await syncStage(b.order.id);
      forgetSuggestions();
      // A part: the app's own dictionary names it in English (and the garage's AI looks it up) — in the background.
      // Every line's name looked at, and the labour charge said by the parts (v0.86).
      aiAfterLine(item.id);
    }));
  };
  /**
   * Dictated (audit 27/11): the microphone in the field — tap, say the lines («колодки передние, диски обе, развал»), tap
   * again. The garage's AI hears them once (services/ai.ts `aiVoiceLines`); each comes on the job as if typed: the
   * dictionary puts its name right, the history gives its price, its kind as its name says (the AI's word when the name
   * does not say it) — and each is in sight with ×. Up to a minute.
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
      await add(name, kind, { qty: l.qty, priceFils: l.price > 0 ? Math.round(l.price * 100) : undefined });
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
      await removeLines([id]);
      haptic('light');
    });
  };

  // The job templates (audit 27/11: seeded, never on the job before) — while nothing is typed, one tap adds the lot.
  const templates = useLiveQuery(() => (opened ? db.jobTemplates.filter((x) => x.active).toArray() : Promise.resolve([] as JobTemplate[])), [opened]);
  const docLang = b.order.docLanguage ?? 'en';
  const addTpl = (tpl: JobTemplate) => {
    focus();
    return run(async () => {
      // Without prices (v1.62): neither the history's nor the template's figure — each is put by «+ Цена»; a service of it — its
      // own price by the nearest car (v1.73), else none either.
      const prices = tpl.items.map((ti) => {
        const p = ti.kind === 'labor' ? svcPrice(lineName(ti.titleEn ?? ''), lineName(ti.titleRu ?? '')) : undefined;
        return p ? servicePatch(p) : null;
      });
      const lines = await addTemplate(b.order.id, tpl.id, 'A', prices, group);
      await syncStage(b.order.id);
      forgetSuggestions();
      haptic('light');
      setAdded((a) => [...a, ...lines.map((l) => ({ id: l.id, title: lineName((docLang === 'ru' ? l.titleRu || l.titleEn : l.titleEn || l.titleRu) ?? ''), kind: (l.kind === 'part' ? 'part' : 'labor') as AutoKind }))]);
    });
  };
  // What usually goes with what was just added (domain/together.ts): not on the job yet, a tap adds it.
  const onJob = useMemo(() => b.items.flatMap((i) => [i.titleEn, i.titleRu].filter((x): x is string => !!x)), [b.items]);
  const hints = useMemo(() => hintsFor(suggestions?.together, added.map((a) => a.title), [...onJob, ...added.map((a) => a.title)]), [suggestions, added, onJob]);
  const idle = !q.trim();

  const placeholder = t(mode === 'auto' ? 'qa.autoPlaceholder' : mode === 'part' ? 'qi.partPlaceholder' : mode === 'labor' ? 'qi.workPlaceholder' : 'qi.servicePlaceholder');
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={
        <span className="qa-title">
          {added.length ? t('qa.addedN', { n: added.length }) : t('qa.title')}
          {heardTalk.can && <RecButton since={heardTalk.since} onTap={recTap} />}
        </span>
      }
      classNames={{ content: 'sheet-grouped qa-sheet' }}
    >
      <div className="qa-body">
        {added.length > 0 && (
          // What this sheet added: each a tap away from coming off again.
          <div className="qa-added" aria-label={t('qa.addedN', { n: added.length })}>
            {added.map((a) => (
              <span key={a.id} className="qa-added-name" data-kind={a.kind}>
                <span className="qa-added-text">{a.title}</span>
                <button type="button" className="qa-added-x" aria-label={t('qa.undo', { name: a.title })} onMouseDown={keep} onClick={() => takeOff(a.id)}>
                  <IconX size={14} stroke={2.6} />
                </button>
              </span>
            ))}
          </div>
        )}
        {idle && (hints.length > 0 || (!added.length && !!templates?.length)) && (
          <div className="qa-hints">
            {hints.length > 0 && (
              <>
                <Text className="qa-hints-title">{t('qa.together')}</Text>
                <div className="chip-row fade-row" data-qa-together>
                  {hints.map((h) => (
                    <button key={h.title} type="button" className="chip" onMouseDown={keep} onClick={() => add(h.title, h.kind)}>
                      <IconPlus size={14} stroke={2.4} aria-hidden />
                      {h.title}
                    </button>
                  ))}
                </div>
              </>
            )}
            {!added.length && !!templates?.length && (
              <>
                <Text className="qa-hints-title">{t('qa.templates')}</Text>
                <div className="chip-row fade-row" data-qa-templates>
                  {templates.map((tpl) => (
                    <button key={tpl.id} type="button" className="chip" onMouseDown={keep} onClick={() => addTpl(tpl)}>
                      {uiLang === 'ru' ? tpl.titleRu : tpl.titleEn}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        {(matches.length > 0 || typed) && (
          <div className="qa-list ios-group" role="listbox" aria-label={t('qi.frequent')}>
            {typed && !exact && (
              <button type="button" role="option" aria-selected={false} className="qa-row qa-new" onMouseDown={keep} onClick={() => add(typed)}>
                <IconPlus size={18} stroke={2.4} aria-hidden />
                <span className="qa-name">{t('qa.addTyped', { name: typed })}</span>
                {/* v0.91.7: put right by the dictionary as it was typed; and its kind as the name says it. */}
                {fixedName && <span className="qa-fixed" data-qa-fixed>{t('qa.fixed')}</span>}
                {typedGuess && <KindMark kind={typedGuess.kind} unsure={!typedGuess.sure} />}
                {said.priceFils ? (
                  <Text span className="qa-price tnum" data-typed-price>
                    {formatAed(said.priceFils, uiLang, false)}
                    {!incl && <span className="qa-price-gross">{` = ${formatAed(typedGross(said.priceFils), uiLang, false)}`}</span>}
                  </Text>
                ) : (
                  <SvcPriceCell p={svcPrice(typed, undefined, mode === 'part' || (auto && typedGuess?.kind === 'part'))} gross={svcGross} />
                )}
              </button>
            )}
            {matches.map((title) => {
              const s = sugOf(title);
              if (!s) return null;
              const side = sideOf(title);
              const k = auto ? kindOfMatch.get(title) : undefined;
              return (
                // Names only (v1.62): no price of a part or the labour charge here — the history's prices are in «+ Цена»; a service's
                // own price by the nearest car (v1.73) — the one it comes with.
                <button key={title} type="button" role="option" aria-selected={cursor >= 0 ? matches[cursor] === title : title === exact} data-cursor={matches[cursor] === title || undefined} className="qa-row" data-side={side} onMouseDown={keep} onClick={() => add(title)}>
                  <span className="qa-name">{title}</span>
                  {have.has(title.trim().toUpperCase()) && (
                    <span className="qa-have" data-qa-have>
                      {t('qa.have')}
                    </span>
                  )}
                  {k && <KindMark kind={k} />}
                  {said.priceFils ? (
                    <Text span className="qa-price tnum" data-typed-price>
                      {formatAed(said.priceFils, uiLang, false)}
                    </Text>
                  ) : (
                    <SvcPriceCell p={svcPrice(s.titleEn || title, s.titleRu, auto ? k === 'part' : mode === 'part')} gross={svcGross} />
                  )}
                </button>
              );
            })}
          </div>
        )}
        <TextInput
          ref={field}
          className="qa-field"
          aria-label={placeholder}
          placeholder={rec.recording ? t('qa.listening', { time: clock(rec.seconds) }) : hearing ? t('qa.hearing') : placeholder}
          // Closed only while the microphone is on. While the AI hears the recording (up to 90 s) the field takes typing: the
          // owner's iPhone recording of 03/12 (v1.40.6) — after «Надиктовать» the field was tapped ten times in 12 s, read-only,
          // and the keyboard never came; the sheet was closed with nothing added.
          readOnly={rec.recording}
          data-dictating={rec.recording || undefined}
          value={q}
          onChange={(e) => setQ(e.currentTarget.value)}
          data-autofocus
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="next"
          leftSection={<IconSearch size={18} stroke={2} />}
          rightSection={
            typed ? (
              <ActionIcon size={34} radius="xl" variant="filled" aria-label={t('qa.add')} onMouseDown={keep} onClick={() => add(exact ?? typed)}>
                <IconArrowUp size={18} stroke={2.6} />
              </ActionIcon>
            ) : canDictate ? (
              // Audit 27/11: the lines said aloud — tap, speak, tap.
              <ActionIcon
                size={34}
                radius="xl"
                variant={rec.recording ? 'filled' : 'light'}
                color={rec.recording ? 'red' : 'cobalt'}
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
              if (!matches.length) return;
              e.preventDefault();
              setCursor((c) => (e.key === 'ArrowDown' ? Math.min(matches.length - 1, c + 1) : Math.max(-1, c - 1)));
              return;
            }
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (cursor >= 0 && matches[cursor]) add(matches[cursor]);
            else if (typed) add(exact ?? typed);
          }}
        />
        {/* The kind, right above the keyboard: one tap — the keyboard stays. */}
        <div className="qa-kinds" role="radiogroup" aria-label={t('qa.kind')}>
          {KINDS.map(({ kind: k, icon: I, color, label }) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={mode === k}
              data-active={mode === k}
              className="qa-kind"
              style={{ '--c': `var(--mantine-color-${color}-6)` } as React.CSSProperties}
              onMouseDown={keep}
              onClick={() => {
                focus();
                if (mode !== k) haptic('selection');
                setMode(k);
              }}
              data-qa-mode={k}
            >
              <I size={17} stroke={2.1} aria-hidden />
              <span>{t(label)}</span>
            </button>
          ))}
        </div>
      </div>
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
 * v1.62: the talk recorded while lines are added. v1.93 (the owner: «убрать автоматический запуск микрофона… оставить отдельную
 * кнопку ручной записи»): a button by the sheet's title — «Запись» starts it, the red dot with its time stops it. Its taps keep the
 * field's focus (and the keyboard).
 */
function RecButton({ since, onTap }: { since?: number; onTap: () => void }) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [since]);
  return since ? (
    <button type="button" className="qa-rec qa-rec-btn tnum tap" data-qa-rec data-on aria-label={t('qa.recStop')} title={t('qa.recStop')} onMouseDown={keep} onClick={onTap}>
      {clock((Math.max(since, now) - since) / 1000)}
      <IconPlayerStopFilled size={12} aria-hidden />
    </button>
  ) : (
    <button type="button" className="qa-rec qa-rec-btn qa-rec-off tap" data-qa-rec-start aria-label={t('qa.recStart')} title={t('qa.recStart')} onMouseDown={keep} onClick={onTap}>
      {t('qa.rec')}
    </button>
  );
}
