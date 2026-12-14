import { ActionIcon, Button, Group, Loader, Modal, SegmentedControl, Stack, Switch, Text, Textarea, TextInput } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconBrandWhatsapp, IconCamera, IconHistory, IconMapPin, IconPhone, IconPinFilled, IconPlus, IconStar, IconStarFilled, IconTruck } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { db, uid } from '../../db/db';
import { CAR_MAKES, canonicalMake, POPULAR_MAKES } from '../../domain/carCatalog';
import { ORIGINS, originsOf, type Origin } from '../../domain/carOrigin';
import { formatPhone, normalizePhone } from '../../domain/phone';
import { alreadyInBase, shortSupplier, supplierMatches } from '../../domain/suppliers';
import { cardFill, cardTwin, type CardField, type CardRead } from '../../domain/supplierCard';
import { starsOf, useOf, type SupplierKnow } from '../../domain/supplierRank';
import { dayShort, formatDate } from '../../domain/dates';
import { formatAed } from '../../domain/money';
import { supplierPaperStats } from '../../services/papers';
import { suppliersRanked } from '../../services/supplierRank';
import { askAgain, askAgainText, searchBoughtParts } from '../../services/priceBook';
import { waCan } from '../../services/whatsapp';
import { replyTime, SupplierProfile } from '../whatsapp/WaParts';
import { StarsPill } from '../job/SupplierAsk';
import type { Supplier } from '../../domain/types';
import { supplierChatLink } from '../../domain/supplierBook';
import { whatsappUrl } from '../../services/messages';
import { archiveSupplier, saveSupplier, setSupplierCard } from '../../services/parts';
import { aiOn } from '../../services/ai';
import { aiTrust } from '../../services/aiTrust';
import { addCardSupplier, forgetCardSupplier, readSupplierCard, type CardBy } from '../../services/supplierCard';
import { AiMark } from '../ai/Ai';
import { CardCamera } from './SupplierCard';
import { ContactTiles, EmptyState, FormRow, List, ListRow, Money, SearchField, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { typedOnly, useAction, useLang, usePhone, useScreenLiveQuery, useSettings } from '../../ui/hooks';
import { DataTable, type Column } from '../../ui/DataTable';
import { SheetFor } from '../../ui/lazy';
import { useMoreRows } from '../../ui/moreRows';
import { PhotoStrip } from '../../ui/PhotoStrip';
import { usePhotoPick } from '../../ui/photoPick';
import { SupplierBookActions } from './SupplierBookActions';
import { SupplierWaRow } from './SupplierWa';
import { partsType } from '../../domain/supplierTidy';
import { emirateName, NO_REGION, regionLabel, SupplierFilters, useSupplierFilter } from './SupplierFilters';
import { Autocomplete } from '@mantine/core';

/**
 * A supplier's card as an iOS form: who, phone, new or used, contractor, the business card, makes, what they sell, map,
 * notes. Adding one (v0.24): the card photographed reads its number (and its name) by itself — several numbers are
 * offered as chips; one already in the base (the same number, the same name) is offered instead of a second one;
 * the number is kept as E.164. An existing one has its WhatsApp, Telegram and call on top.
 *
 * v1.74 (the owner: «камеру с ИИ, которая по фото визитки добавляет поставщика… снял переднюю часть визитки и заднюю часть, и ИИ
 * автоматически создал карточку поставщика»): the card — its front and back, the app's camera on the phone — is read by the
 * garage's AI (services/supplierCard.ts): the name (and in Arabic), every number (its WhatsApp first; the rest — chips to pick
 * the main one), the address, the makes, what it sells, new or used, a contractor, the person, the TRN and the e-mail — into
 * the empty fields only, its mark by each, «Отменить». Opened by the Suppliers tab's own camera (`autoSave`), a new one sure
 * and not in the base is saved at once — the sheet stays on it to put right, «Отменить» takes it back. No AI — the phone reads
 * the numbers and the name, as before; nothing saved by itself.
 */
export function SupplierSheet({
  supplier,
  onClose,
  opened = true,
  onSaved,
  onExisting,
  cardSides,
  autoSave,
}: {
  supplier: Partial<Supplier> | null;
  onClose: () => void;
  opened?: boolean;
  /** Saved: the supplier as it is now (a new one picked by the sheet that opened this one). */
  onSaved?: (s: Supplier) => void;
  /** The one already in the base tapped instead (else it opens here). */
  onExisting?: (s: Supplier) => void;
  /** v1.74: the card's sides just taken (front first) — read as the sheet opens. */
  cardSides?: File[];
  /** v1.74: a new one read off its card by the AI, sure and not in the base — saved at once (the Suppliers tab's camera). */
  autoSave?: boolean;
}) {
  const { t } = useTranslation();
  // v1.70 (PC audit Г7): a PC adds the card's photo from a file — «Добавить визитку».
  const onPhone = usePhone();
  const { run, busy } = useAction();
  const [v, setV] = useState<Partial<Supplier>>({});
  const [make, setMake] = useState('');
  const [kept, setKept] = useState<string[]>([]);
  const [fresh, setFresh] = useState<{ id: string; file: File; src: string }[]>([]);
  const [reading, setReading] = useState(false);
  /** v1.74: the fields the card filled by the AI (its mark beside them, until typed over). */
  const [byAi, setByAi] = useState<CardField[]>([]);
  /** v1.74: the card's camera (front, back) on the phone. */
  const [cam, setCam] = useState(false);
  const all = useLiveQuery(() => db.suppliers.toArray(), []);
  // What the sheet holds now — a card's read lands on what is there when it comes, not on what was there when it was taken.
  const now = useRef(v);
  now.current = v;
  const freshNow = useRef(fresh);
  freshNow.current = fresh;
  /** Which opening of the sheet a read belongs to: one that comes back after the sheet closed or turned to another — dropped. */
  const opening = useRef(0);
  /** The card read last (a twin opened instead is filled by it too); an AI field typed over (counted once, at «Сохранить»). */
  const lastRead = useRef<{ read: CardRead; by: CardBy } | undefined>(undefined);
  const editedAi = useRef(false);
  const allNow = useRef(all);
  allNow.current = all;
  // What was bought from it (v0.38): its jobs, parts, returns, the last time — on its card.
  const ranked = useLiveQuery(() => (supplier?.id ? suppliersRanked() : undefined), [supplier?.id]);
  const use = supplier?.id && ranked ? useOf(ranked.use, supplier.id) : undefined;
  const know = supplier?.id ? ranked?.know.get(supplier.id) : undefined;
  // v0.99 (audit Ч14): the card taken from the top of a new supplier's sheet — read as the strip's photo is.
  const addCard = useRef<(files: File[]) => void>(() => undefined);
  const cardPick = usePhotoPick((files) => addCard.current(files));
  useEffect(() => {
    opening.current++;
    // Its number as it is read out: «+971 50 765 4321» (kept as E.164).
    const start = supplier?.phone ? { ...supplier, phone: formatPhone(normalizePhone(supplier.phone) ?? supplier.phone) } : supplier ?? {};
    setV(start);
    // (a card's read may land before the next drawing: it lands on this one)
    now.current = start;
    setMake('');
    setKept(supplier?.cardMediaIds ?? []);
    setFresh([]);
    setByAi([]);
    setReading(false);
    lastRead.current = undefined;
    editedAi.current = false;
    freshNow.current = [];
    // v1.74: the card's sides taken before the sheet opened (the Suppliers tab's camera) — read at once.
    if (supplier && cardSides?.length) addCard.current(cardSides);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplier]);
  // Closed (or gone) while a card is read: its read lands nowhere — nothing filled, nothing saved.
  const wasOpen = useRef(opened);
  useEffect(() => {
    // (a sheet slides in closed for a frame — only a sheet that was open and closes drops the read)
    if (wasOpen.current && !opened) opening.current++;
    wasOpen.current = opened;
  }, [opened]);
  // The local addresses of the photos taken now go with the sheet.
  useEffect(
    () => () => {
      opening.current++;
      freshNow.current.forEach((p) => URL.revokeObjectURL(p.src));
    },
    [],
  );
  if (!supplier) return null;
  const makes = v.makes ?? [];
  const toggleMake = (m: string) => typed({ makes: makes.includes(m) ? makes.filter((x) => x !== m) : [...makes, m] }, 'makes');
  const chips = [...new Set([...makes, ...POPULAR_MAKES])];
  // v1.15: the countries of its parts — read from its name and makes (on the card, in its chat, bought from it), or set here
  const derived = originsOf({ ...v, origins: undefined, name: v.name ?? '' }, [...(know?.makes.map((m) => m.make) ?? []), ...Object.keys(use?.makeJobs ?? {})]);
  const origins = v.origins?.length ? v.origins : derived.list;
  const toggleOrigin = (o: Origin) => {
    const next = ORIGINS.filter((x) => (x === o ? !origins.includes(o) : origins.includes(x)));
    // back to what its name and makes say — not set by hand any more
    const asRead = next.join() === ORIGINS.filter((x) => derived.list.includes(x)).join();
    setV({ ...v, origins: asRead || !next.length ? undefined : next });
  };
  // The one already in the base this new one would be (its number, its name).
  const twin = !v.id && all ? alreadyInBase(all, v) ?? (v.phones?.length ? cardTwin(all, { phones: v.phones }) : undefined) : undefined;
  const openTwin = (s: Supplier) => {
    if (onExisting) return onExisting(s);
    const shown = s.phone ? { ...s, phone: formatPhone(normalizePhone(s.phone) ?? s.phone) } : s;
    // v1.74: the card just read fills what the one in the base lacks (its other numbers, the address…) — kept at «Сохранить»,
    // with the card's photos.
    const read = lastRead.current;
    if (read) {
      const { next, filled } = cardFill<Partial<Supplier>>(shown, read.read);
      setV(next);
      setByAi(read.by === 'ai' ? filled : []);
    } else {
      setV(shown);
      setByAi([]);
    }
    setKept(s.cardMediaIds ?? []);
  };
  /** A field typed over is the manager's: the AI's mark goes. */
  const typed = (patch: Partial<Supplier>, ...fields: CardField[]) => {
    setV({ ...v, ...patch });
    const gone = byAi.filter((k) => fields.includes(k));
    if (!gone.length) return;
    editedAi.current = true;
    setByAi(byAi.filter((k) => !fields.includes(k)));
  };
  const aiMark = (k: CardField, size = 16) => (byAi.includes(k) ? <AiMark size={size} label={t('suppliers.byAi')} /> : null);

  /**
   * The card's read put into the empty fields (the AI's mark by each, «Отменить»); from the Suppliers tab's camera, a new one the
   * AI read surely and not in the base — saved at once with its photos.
   */
  const fillFrom = (read: CardRead, by: CardBy, sides: File[]) => {
    const cur = now.current;
    const { next, filled } = cardFill<Partial<Supplier>>(cur, read);
    if (!filled.length) return;
    const shown: Partial<Supplier> = next.phone && next.phone !== cur.phone ? { ...next, phone: formatPhone(next.phone) } : next;
    setV(shown);
    now.current = shown;
    if (by === 'ai') setByAi((was) => [...new Set([...was, ...filled])]);
    haptic('success');
    const base = allNow.current;
    const name = shown.name?.trim();
    if (autoSave && by === 'ai' && !cur.id && name && base && !alreadyInBase(base, shown) && !cardTwin(base, read)) return void made(shown, name, sides);
    if (by !== 'ai') return;
    aiTrust('card', 'taken');
    undoToast(
      t('suppliers.cardFilled'),
      t('common.undo'),
      () => {
        aiTrust('card', 'undone');
        const back: Partial<Supplier> = { ...now.current };
        for (const k of filled) if (JSON.stringify(back[k]) === JSON.stringify(shown[k])) (back as Record<string, unknown>)[k] = cur[k];
        setV(back);
        setByAi((was) => was.filter((k) => !filled.includes(k)));
      },
      { replace: false },
    );
  };
  /** Saved at once (v1.74): the sheet stays on it; «Отменить» — it and its card's photos gone, the sheet closed. */
  const made = (shown: Partial<Supplier>, name: string, sides: File[]) => {
    const n = opening.current;
    void run(async () => {
      const s = await addCardSupplier({ ...shown, name }, sides, 'ai');
      if (n === opening.current) {
        const taken = new Set(sides);
        setFresh((f) => {
          f.filter((x) => taken.has(x.file)).forEach((x) => URL.revokeObjectURL(x.src));
          return f.filter((x) => !taken.has(x.file));
        });
        setKept(s.cardMediaIds ?? []);
        setV((cur) => ({ ...cur, id: s.id, createdAt: s.createdAt, cardMediaIds: s.cardMediaIds }));
      }
      undoToast(t('suppliers.cardAdded', { name: shortSupplier(s.name) }), t('common.undo'), () => {
        void forgetCardSupplier(s.id, 'ai');
        if (n === opening.current) onClose();
      });
    });
  };
  /** The card's sides (the first two photos taken in this sheet) read: the AI, else the phone. */
  const readSides = (sides: File[]) => {
    if (!sides.length) return;
    const n = opening.current;
    setReading(true);
    void readSupplierCard(sides).then(({ read, by }) => {
      if (n !== opening.current) return;
      setReading(false);
      if (!read) {
        notifications.show({ message: t('suppliers.cardNotRead'), autoClose: 3000 });
        return;
      }
      lastRead.current = { read, by };
      fillFrom(read, by, sides);
    });
  };
  addCard.current = (files) => {
    const added = files.map((file) => ({ id: uid(), file, src: URL.createObjectURL(file) }));
    const sides = [...freshNow.current, ...added].map((x) => x.file).filter((f) => f.type.startsWith('image/')).slice(0, 2);
    setFresh((f) => [...f, ...added]);
    freshNow.current = [...freshNow.current, ...added];
    readSides(sides);
  };
  const save = () =>
    run(async () => {
      const phone = v.phone?.trim() ? normalizePhone(v.phone) ?? v.phone.trim() : undefined;
      // v1.74: the other numbers — never the main one again
      const phones = (v.phones ?? []).filter((p) => p !== phone);
      const s = await saveSupplier({ ...v, name: v.name ?? '', phone, phones: phones.length ? phones : undefined, makes: makes.length ? makes : undefined, parts: v.parts?.trim() || undefined, address: v.address?.trim() || undefined, locationUrl: v.locationUrl?.trim() || undefined, notes: v.notes?.trim() || undefined });
      if (editedAi.current) {
        aiTrust('card', 'edited');
        editedAi.current = false;
      }
      if (fresh.length || kept.length !== (v.cardMediaIds ?? []).length) await setSupplierCard(s.id, kept, fresh.map((f) => f.file));
      haptic('light');
      setV((cur) => ({ ...cur, id: s.id }));
      onSaved?.(s);
      onClose();
    }, 'common.saved');
  const main = v.phone?.trim() ? normalizePhone(v.phone) : null;
  // v1.74: every number it has (the card's) — a chip makes one the main number, the others stay its numbers
  const numbers = [...new Set([...(main ? [main] : []), ...(v.phones ?? [])])];
  const pickNumber = (p: string) => typed({ phone: formatPhone(p), phones: numbers.filter((x) => x !== p) }, 'phone', 'phones');
  const chat = v.id ? supplierChatLink(v) : undefined;
  const shoot = () => (onPhone ? setCam(true) : cardPick.gallery());
  return (
    <Modal opened={opened} onClose={onClose} title={v.id ? t('parts.editSupplier') : t('parts.addSupplier')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="lg">
        {v.id && (v.phone || chat) && <ContactTiles phone={v.phone ? main ?? v.phone : ''} whatsappHref={chat} />}
        {!v.id && !kept.length && !fresh.length && (
          <Button size="lg" variant="light" leftSection={<IconCamera size={20} />} rightSection={aiOn() ? <AiMark size={18} /> : undefined} {...cardPick.handlers} onClick={() => !cardPick.consumeClick() && shoot()} data-card-shot>
            {t(onPhone ? 'suppliers.cardShot' : 'suppliers.cardShotDesk')}
          </Button>
        )}
        {cardPick.inputs}
        {cam && (
          <CardCamera
            onDone={(sides) => {
              setCam(false);
              addCard.current(sides);
            }}
            onClose={() => setCam(false)}
          />
        )}
        {/* v1.74: the AI reading the card — the fields fill in a few seconds */}
        {reading && aiOn() && (
          <div className="card-reading" role="status" data-card-reading>
            <AiMark size={20} busy />
            <span>{t('suppliers.cardReading')}</span>
          </div>
        )}
        {use && use.jobs > 0 && (
          <div className="supplier-stats" data-supplier-stats>
            <span>
              <b className="tnum">{use.jobs}</b> {t('suppliers.statJobs', { count: use.jobs })}
            </span>
            <span>
              <b className="tnum">{use.lines}</b> {t('suppliers.statParts', { count: use.lines })}
            </span>
            {use.returns > 0 && (
              <span>
                <b className="tnum">{use.returns}</b> {t('suppliers.statReturns', { count: use.returns })}
              </span>
            )}
            {use.lastAt && (
              // «последний раз вчера» (Л18: a bold «Вчера» alone, no word with it).
              <span>
                {t('suppliers.statLast', { when: dayShort(use.lastAt).word ? t(`common.${dayShort(use.lastAt).word}`).toLowerCase() : dayShort(use.lastAt).text })}
              </span>
            )}
          </div>
        )}
        {/* What its paper invoices taught (v1.05): how many, the money, since when, what it sold most, for which makes. */}
        {v.id && <PaperBlock supplierId={v.id} onOpen={onClose} />}
        {/* What its WhatsApp chat taught (v0.91): how it answers the garage's requests. */}
        {know && know.seen.turns + know.seen.open > 0 && (
          <div className="supplier-stats" data-supplier-wa>
            <StarsPill s={{}} know={know} />
            <span>
              <b className="tnum">{know.seen.turns + know.seen.open}</b> {t('suppliers.statAsked')}
            </span>
            <span>
              <b className="tnum">{know.seen.answered}</b> {t('suppliers.statAnswered')}
            </span>
            {know.seen.priced > 0 && (
              <span>
                <b className="tnum">{know.seen.priced}</b> {t('suppliers.statPriced')}
              </span>
            )}
            {know.seen.na > 0 && (
              <span>
                <b className="tnum">{know.seen.na}</b> {t('suppliers.statNa')}
              </span>
            )}
            {know.seen.replyMin !== undefined && (
              <span>
                ~<b className="tnum">{replyTime(t, know.seen.replyMin)}</b>
              </span>
            )}
          </div>
        )}
        {/* What it is by its whole history (v0.91.6): makes, parts, original / copy / used, since when. */}
        {know && <SupplierProfile seen={know.seen} />}
        <div className="ios-group">
          <div className="ios-row left line-name">
            <TextInput aria-label={t('suppliers.name')} placeholder={t('suppliers.name')} value={v.name ?? ''} onChange={(e) => typed({ name: e.currentTarget.value }, 'name')} w="100%" rightSection={aiMark('name', 18)} data-supplier-name />
          </div>
          {/* The name as it came, in Arabic (v0.60: put in English by the app). */}
          {v.nameAr && (
            <div className="supplier-name-ar" dir="rtl" data-name-ar>
              {v.nameAr}
            </div>
          )}
          <FormRow label={t('customer.phone')}>
            <TextInput
              aria-label={t('customer.phone')}
              type="tel"
              placeholder="05X XXX XXXX"
              value={v.phone ?? ''}
              onChange={(e) => typed({ phone: e.currentTarget.value }, 'phone')}
              rightSection={reading ? aiOn() ? <AiMark size={18} busy /> : <Loader size={16} /> : aiMark('phone', 18)}
              data-supplier-phone
            />
          </FormRow>
          {/* v1.08: its WhatsApp — the number its messages go to, checked */}
          {supplier.id && <SupplierWaRow id={supplier.id} />}
          {numbers.length > 1 && (
            <div className="ios-row">
              <div className="chip-row wrap" aria-label={t('suppliers.numbers')} data-card-phones>
                {numbers.map((p) => (
                  <button key={p} type="button" className="chip" data-active={main === p} onClick={() => pickNumber(p)}>
                    {formatPhone(p)}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="ios-row">
            <SegmentedControl
              fullWidth
              style={{ flex: 1 }}
              aria-label={t('suppliers.condition')}
              value={v.condition ?? partsType({ ...supplier, name: supplier.name ?? '' }) ?? 'both'}
              onChange={(c) => typed({ condition: c as Supplier['condition'] }, 'condition')}
              data={(['new', 'used', 'both'] as const).map((c) => ({ value: c, label: t(`suppliers.cond.${c}`) }))}
            />
          </div>
          <FormRow
            label={
              <span className="supplier-ai-label">
                {t('suppliers.contractor')}
                {aiMark('service')}
              </span>
            }
          >
            <Switch aria-label={t('suppliers.contractor')} checked={!!v.service} onChange={(e) => typed({ service: e.currentTarget.checked || undefined }, 'service')} />
          </FormRow>
          {/* The manager's stars (v0.38): a tap — that many, the same star again — none. */}
          <FormRow label={t('suppliers.rating')}>
            <div className="star-row" role="radiogroup" aria-label={t('suppliers.rating')}>
              {[1, 2, 3, 4, 5].map((n) => {
                const on = (starsOf(v) ?? 0) >= n;
                return (
                  <button key={n} type="button" className="star-btn" role="radio" aria-checked={starsOf(v) === n} aria-label={`${n}`} data-on={on || undefined} onClick={() => setV({ ...v, reliability: starsOf(v) === n ? undefined : n })}>
                    {on ? <IconStarFilled size={24} aria-hidden /> : <IconStar size={24} stroke={1.7} aria-hidden />}
                  </button>
                );
              })}
            </div>
          </FormRow>
        </div>

        {twin && (
          <button type="button" className="suggest" data-twin={twin.id} onClick={() => openTwin(twin)}>
            <IconTruck size={20} stroke={1.8} aria-hidden />
            <span style={{ minWidth: 0 }}>
              <Text span fw={600} c="cobalt.6">
                {t('suppliers.already')}
              </Text>
              <Text span>{` · ${twin.name}`}</Text>
              {twin.phone && (
                <Text span c="dimmed">
                  {` · ${formatPhone(normalizePhone(twin.phone) ?? twin.phone)}`}
                </Text>
              )}
            </span>
          </button>
        )}

        {/* The tile says «Визитка» itself (Л18: a title and a tile with the same word). */}
        <div>
          <PhotoStrip
            name="card"
            addLabel={t('suppliers.cardAdd')}
            photos={[...kept.map((id) => ({ id, removable: true })), ...fresh.map((p) => ({ id: p.id, src: p.src, removable: true }))]}
            onAdd={(files) => addCard.current(files)}
            onRemove={(p) => (p.src ? setFresh((f) => f.filter((x) => x.id !== p.id)) : setKept((k) => k.filter((x) => x !== p.id)))}
          />
        </div>

        <div data-supplier-origins>
          <div className="group-title">
            {t('suppliers.origin.title')}
            {origins.length > 0 && <span className="count">{t(v.origins?.length ? 'suppliers.origin.byHand' : derived.by === 'name' ? 'suppliers.origin.byName' : 'suppliers.origin.byMakes')}</span>}
          </div>
          <div className="chip-row wrap" aria-label={t('suppliers.origin.title')}>
            {ORIGINS.map((o) => (
              <button key={o} type="button" className="chip" data-active={origins.includes(o)} data-origin={o} onClick={() => toggleOrigin(o)}>
                {t(`suppliers.origin.${o}`)}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="group-title">
            {t('suppliers.makes')}
            {supplier.guessed?.includes('makes') && JSON.stringify(makes) === JSON.stringify(supplier.makes ?? []) && <span className="guess-mark">{t('suppliers.guessed')}</span>}
            {aiMark('makes')}
          </div>
          <div className="chip-row wrap" aria-label={t('suppliers.makes')}>
            {chips.map((m) => (
              <button key={m} type="button" className="chip" data-active={makes.includes(m)} onClick={() => toggleMake(m)}>
                {m}
              </button>
            ))}
          </div>
          <Autocomplete
            mt="sm"
            aria-label={t('suppliers.otherMake')}
            placeholder={t('suppliers.otherMake')}
            data={CAR_MAKES.filter((m) => !chips.includes(m))}
            filter={typedOnly}
            limit={6}
            value={make}
            onChange={setMake}
            onOptionSubmit={(m) => {
              toggleMake(canonicalMake(m));
              setTimeout(() => setMake(''), 0);
            }}
          />
        </div>

        <div className="ios-group">
          <div className="ios-row left">
            <Textarea
              aria-label={t('suppliers.parts')}
              placeholder={t('suppliers.partsHint')}
              autosize
              minRows={1}
              value={v.parts ?? ''}
              onChange={(e) => typed({ parts: e.currentTarget.value }, 'parts')}
              w="100%"
              rightSectionWidth={96}
              rightSection={supplier.guessed?.includes('parts') && v.parts === supplier.parts ? <span className="guess-mark" data-guessed="parts">{t('suppliers.guessed')}</span> : aiMark('parts')}
            />
          </div>
          {/* v1.74: where the shop is — its card says it */}
          <div className="ios-row left">
            <TextInput aria-label={t('suppliers.address')} placeholder={t('suppliers.address')} value={v.address ?? ''} onChange={(e) => typed({ address: e.currentTarget.value }, 'address')} w="100%" rightSection={aiMark('address')} data-supplier-address />
          </div>
          <div className="ios-row left">
            <TextInput aria-label={t('parts.location')} placeholder={t('suppliers.mapHint')} value={v.locationUrl ?? ''} onChange={(e) => setV({ ...v, locationUrl: e.currentTarget.value })} w="100%" />
          </div>
          <div className="ios-row left">
            <Textarea aria-label={t('common.notes')} placeholder={t('common.notes')} autosize minRows={1} value={v.notes ?? ''} onChange={(e) => typed({ notes: e.currentTarget.value }, 'notes')} w="100%" rightSection={aiMark('notes')} data-supplier-notes />
          </div>
        </div>

        {twin ? (
          <Stack gap="xs">
            <Button size="lg" onClick={() => openTwin(twin)} data-open-twin>
              {t('suppliers.openTwin', { name: twin.name })}
            </Button>
            <Button size="lg" variant="subtle" color="gray" loading={busy} disabled={!v.name?.trim()} onClick={save} data-save-anyway>
              {t('suppliers.saveAnyway')}
            </Button>
          </Stack>
        ) : (
          <Button size="lg" loading={busy} disabled={!v.name?.trim()} onClick={save}>
            {t('common.save')}
          </Button>
        )}
        {v.id && !v.archivedAt && (
          // Off the lists — with «Отменить» (v0.99, audit Ч20): nothing of it is deleted.
          <Button
            variant="subtle"
            color="red"
            onClick={() => {
              const id = v.id!;
              const name = v.name ?? '';
              void run(async () => {
                await archiveSupplier(id, true);
                onClose();
                undoToast(t('suppliers.offList', { name }), t('common.undo'), () => void archiveSupplier(id, false));
              });
            }}
            data-supplier-off
          >
            {t('suppliers.takeOff')}
          </Button>
        )}
      </Stack>
    </Modal>
  );
}

/**
 * What a supplier's paper invoices taught (v1.05, the multi-scanner): how many, for how much, the last one, what it sold
 * most (its last price), for which makes — a tap, its invoices.
 */
function PaperBlock({ supplierId, onOpen }: { supplierId: string; onOpen: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const st = useLiveQuery(() => supplierPaperStats(supplierId), [supplierId]);
  if (!st?.papers) return null;
  const go = () => {
    onOpen();
    navigate(`/money/papers?supplier=${supplierId}`);
  };
  return (
    <button type="button" className="supplier-papers" onClick={go} data-supplier-papers={st.papers} data-route={`/money/papers?supplier=${supplierId}`}>
      <span className="supplier-stats">
        <span>
          <b className="tnum">{st.papers}</b> {t('papers.papersWord', { count: st.papers })}
        </span>
        <span>{t('papers.cardTotal', { sum: formatAed(st.totalFils) })}</span>
        {st.lastAt && (
          <span>
            <b>{formatDate(st.lastAt)}</b>
          </span>
        )}
      </span>
      {st.parts.length > 0 && (
        <span className="supplier-papers-often">
          <span className="supplier-papers-label">{t('papers.often')}</span>
          {st.parts.slice(0, 5).map((p) => (
            <span key={p.part} className="supplier-papers-part">
              {p.part}
              {p.times > 1 && <span className="tnum"> ×{p.times}</span>}
              {p.lastFils !== undefined && <span className="supplier-papers-price"> · {formatAed(p.lastFils)}</span>}
            </span>
          ))}
        </span>
      )}
      {st.makes.length > 0 && <span className="supplier-papers-makes">{st.makes.slice(0, 6).map((m) => `${m.make} ×${m.n}`).join(' · ')}</span>}
    </button>
  );
}

/**
 * A supplier's row on the phone (v0.60.1): drawn again only when its supplier, area or jobs change — a list of a thousand
 * drawn as it is scrolled does not draw the rows above again each time it grows.
 */
/** A supplier's countries in words: two at most, then how many more (v1.15). */
export function originWords(origins: Origin[] | undefined, t: (k: string) => string): string {
  if (!origins?.length) return '';
  return [...origins.slice(0, 2).map((o) => t(`suppliers.origin.${o}`)), ...(origins.length > 2 ? [`+${origins.length - 2}`] : [])].join(' · ');
}

const SupplierRow = memo(function SupplierRow({ s, area, jobs, papers, know, top, origins, onOpen }: { s: Supplier; area?: string; jobs: number; papers?: number; know?: SupplierKnow; top?: boolean; origins?: Origin[]; onOpen: (s: Supplier) => void }) {
  const { t } = useTranslation();
  return (
    <ListRow
      onClick={() => onOpen(s)}
      title={
        <span className="supplier-name">
          {/* The pin after the name (К7: before it the name started 9 pt right of its neighbours'). */}
          <span className="supplier-name-text">{s.name}</span>
          {top && <IconPinFilled size={14} className="wa-row-top" aria-label={t('wa.top.label')} data-supplier-top />}
          <StarsPill s={s} know={know} />
        </span>
      }
      subtitle={
        [
          // v1.15: the countries of its parts first («Японские · Корейские»)
          originWords(origins, t),
          area ?? '',
          jobs ? t('suppliers.jobs', { count: jobs }) : '',
          // v1.06: its invoices read — how much the garage bought from it before the app
          papers ? `${papers} ${t('papers.papersWord', { count: papers })}` : '',
          s.service ? t('suppliers.contractor') : partsType(s) ? t(`suppliers.cond.${partsType(s)}`) : '',
          s.makes?.join(', '),
          s.parts,
        ]
          .filter(Boolean)
          .join(' · ') || (s.phone ? formatPhone(s.phone) : undefined)
      }
      right={
        <Group gap={6} wrap="nowrap" style={{ flexShrink: 0 }}>
          {s.locationUrl && (
            <ActionIcon component="a" href={s.locationUrl} target="_blank" rel="noopener" variant="light" color="gray" size={36} radius="xl" aria-label={t('parts.map')} onClick={(e: React.MouseEvent) => e.stopPropagation()}>
              <IconMapPin size={18} />
            </ActionIcon>
          )}
          {(s.whatsapp || s.phone || supplierChatLink(s)) && (
            <ActionIcon component="a" href={s.whatsapp ? whatsappUrl(s.whatsapp, '') : supplierChatLink(s) ?? whatsappUrl(s.phone!, '')} target="_blank" rel="noopener" variant="light" color="gray" size={36} radius="xl" aria-label="WhatsApp" onClick={(e: React.MouseEvent) => e.stopPropagation()}>
              <IconBrandWhatsapp size={19} />
            </ActionIcon>
          )}
          {s.phone && (
            <ActionIcon component="a" href={`tel:${s.phone}`} variant="light" color="gray" size={36} radius="xl" aria-label={t('customer.call')} onClick={(e: React.MouseEvent) => e.stopPropagation()}>
              <IconPhone size={18} />
            </ActionIcon>
          )}
        </Group>
      }
    />
  );
});

/**
 * The parts bought, searched (v1.06, the owner: «в поиске поставщиков любую запчасть из истории инвойсов… передний бампер
 * Toyota Land Cruiser… у этого поставщика уже куплена была… заново могу запрос дать ему для точности»): a part and a car typed —
 * the invoices' lines that fit, this car first: the line as printed, who, for how much (one piece, without VAT), when; a tap —
 * the supplier's card; «Спросить» — the question to it in «Проверить и отправить» (sent only by the manager's tap).
 */
export function BoughtSearch({ found, onOpen }: { found?: Awaited<ReturnType<typeof searchBoughtParts>>; onOpen: (s: Supplier) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { run } = useAction();
  const settings = useSettings();
  if (!found?.hits.length) return null;
  const hits = found.hits.slice(0, 12);
  return (
    <div className="bought-search" data-bought-search={found.hits.length}>
      <div className="group-title">
        {/* v1.07: a part number typed — said so */}
        {found.byNumber ? t('suppliers.bought.byNumber') : t('suppliers.bought.title')}
        <span className="count">{found.hits.length}</span>
      </div>
      <List>
        {hits.map(({ point: p, near }) => {
          const sup = found.suppliers.get(p.supplierId ?? '');
          return (
            <ListRow
              key={p.id}
              onClick={sup ? () => onOpen(sup) : undefined}
              left={<IconHistory size={20} stroke={1.9} color={near >= 2 ? 'var(--mantine-color-teal-6)' : 'var(--app-label-2)'} aria-hidden />}
              title={<span className="bought-hit-name">{p.name || p.part}</span>}
              subtitle={[p.partNumber ? `№ ${p.partNumber}` : '', sup ? shortSupplier(sup.name) : t('priceBook.someone'), [p.make, p.model].filter(Boolean).join(' ') || t('suppliers.bought.noCar'), `${p.via === 'paper' ? '' : `${t('job.hist.told')} `}${p.at.slice(5, 7)}/${p.at.slice(0, 4)}`, p.kind === 'oem' ? t('priceBook.oem') : ''].filter(Boolean).join(' · ')}
              right={
                <Group gap={8} wrap="nowrap" style={{ flexShrink: 0 }}>
                  <Money fils={p.costFils!} bare />
                  {sup?.phone && (
                    <ActionIcon
                      variant="light"
                      color="green"
                      size={36}
                      radius="xl"
                      aria-label={t('suppliers.bought.ask')}
                      data-bought-ask={p.id}
                      onClick={(e: React.MouseEvent) => {
                        e.stopPropagation();
                        if (!waCan()) {
                          window.open(whatsappUrl(sup.phone!, askAgainText(p, found.car, settings?.name)), '_blank', 'noopener');
                          return;
                        }
                        void run(() => askAgain(p, found.car));
                      }}
                    >
                      <IconBrandWhatsapp size={19} />
                    </ActionIcon>
                  )}
                </Group>
              }
            />
          );
        })}
      </List>
      {found.hits.length > hits.length && (
        <Text c="dimmed" size="sm" ta="center" mt={6}>
          {t('suppliers.bought.more', { n: found.hits.length - hits.length, lang })}
        </Text>
      )}
    </div>
  );
}

/** What comes after a full-screen layer that just closed itself: once its step in the history is popped (a moment; at most 400 ms). */
function afterLayer(fn: () => void) {
  let timer = 0;
  const go = () => {
    window.removeEventListener('popstate', go);
    window.clearTimeout(timer);
    fn();
  };
  window.addEventListener('popstate', go);
  timer = window.setTimeout(go, 400);
}

/**
 * The supplier list: a search over names, makes and what they sell; a tap opens the card, the phone
 * and WhatsApp are one tap from the row; one's own list comes in from Excel or CSV. The most used and best rated first
 * (v0.38), each with its stars and how many jobs it supplied.
 */
export function SuppliersTab() {
  const { t } = useTranslation();
  const ranked = useScreenLiveQuery(suppliersRanked, []);
  const all = ranked?.list;
  // Opened from the search: the supplier found is the one shown.
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [edit, setEdit] = useState<Partial<Supplier> | null>(null);
  const phone = usePhone();
  const lang = useLang();
  // v1.74: a supplier off its business card — the camera (front, back), then its card filled and saved by the AI
  const [sides, setSides] = useState<File[]>();
  const [cam, setCam] = useState(false);
  const fromCard = (files: File[]) => {
    const pics = files.filter((f) => f.type.startsWith('image/')).slice(0, 2);
    if (!pics.length) return;
    setSides(pics);
    setEdit({});
  };
  const cardPick = usePhotoPick(fromCard, { multiple: true });
  const shootCard = () => (phone ? setCam(true) : cardPick.gallery());
  const cardButton = (main: boolean) => (
    <Button
      variant={main ? 'filled' : 'default'}
      leftSection={<IconCamera size={18} />}
      rightSection={aiOn() ? <AiMark size={16} /> : undefined}
      {...cardPick.handlers}
      onClick={() => !cardPick.consumeClick() && shootCard()}
      data-card-scan
    >
      {t(phone ? 'suppliers.cardShot' : 'suppliers.cardShotDesk')}
    </Button>
  );
  // v1.15: the makes it is known for besides its card (its chat's, those bought from it) — its countries are read from them too
  const seen = useCallback((x: Supplier) => (ranked ? [...(ranked.know.get(x.id)?.makes.map((m) => m.make) ?? []), ...Object.keys(useOf(ranked.use, x.id).makeJobs)] : []), [ranked]);
  const filter = useSupplierFilter(all, seen);
  // v1.06: the parts bought, searched with the same words (a part, a car)
  const bought = useScreenLiveQuery(() => (q.trim().length >= 3 ? searchBoughtParts(q) : Promise.resolve(undefined)), [q]);
  // Found by its name, makes, what it sells — or its number as said here (050…); by region, make and kind (v0.60).
  const list = (all ?? []).filter((s) => filter.pass(s) && supplierMatches(s, q, s.service ? t('suppliers.contractor') : ''));
  const regionOfS = (s: Supplier) => filter.facts.regions.get(s.id);
  // On the phone the list goes by emirate, the most suppliers first (an emirate picked — that one alone).
  const grouped = (() => {
    if (filter.f.region) return [{ key: filter.f.region, rows: list }];
    const by = new Map<string, Supplier[]>();
    for (const s of list) {
      const k = regionOfS(s)?.emirate ?? NO_REGION;
      const g = by.get(k);
      if (g) g.push(s);
      else by.set(k, [s]);
    }
    return [...by.entries()].sort((a, b) => (a[0] === NO_REGION ? 1 : b[0] === NO_REGION ? -1 : b[1].length - a[1].length)).map(([key, rows]) => ({ key, rows }));
  })();
  // v0.60.1 (1000+ suppliers made the screen hang): the rows drawn as the list is scrolled — the first thirty at once.
  const shown = useMoreRows(list.length, `${q}|${filter.f.region}|${filter.f.area}|${filter.f.origin}|${filter.f.make}|${filter.f.type}`);
  let room = shown.limit;
  const groups = grouped
    .map((g) => {
      const rows = g.rows.slice(0, Math.max(0, room));
      room -= rows.length;
      return { key: g.key, total: g.rows.length, rows };
    })
    .filter((g) => g.rows.length);
  if (!all) return null;
  const contact = (s: Supplier, size: number) => (
    <Group gap={6} wrap="nowrap" style={{ flexShrink: 0 }}>
      {s.locationUrl && (
        <ActionIcon component="a" href={s.locationUrl} target="_blank" rel="noopener" variant="light" color="gray" size={size} radius="xl" aria-label={t('parts.map')} onClick={(e: React.MouseEvent) => e.stopPropagation()}>
          <IconMapPin size={18} />
        </ActionIcon>
      )}
      {(s.whatsapp || s.phone || supplierChatLink(s)) && (
        <ActionIcon component="a" href={s.whatsapp ? whatsappUrl(s.whatsapp, '') : supplierChatLink(s) ?? whatsappUrl(s.phone!, '')} target="_blank" rel="noopener" variant="light" color="gray" size={size} radius="xl" aria-label="WhatsApp" onClick={(e: React.MouseEvent) => e.stopPropagation()}>
          <IconBrandWhatsapp size={19} />
        </ActionIcon>
      )}
      {s.phone && (
        <ActionIcon component="a" href={`tel:${s.phone}`} variant="light" color="gray" size={size} radius="xl" aria-label={t('customer.call')} onClick={(e: React.MouseEvent) => e.stopPropagation()}>
          <IconPhone size={18} />
        </ActionIcon>
      )}
    </Group>
  );
  // On a PC (v0.41): a table — the best first as on the phone (the ranking), or by a column clicked.
  const cols: Column<Supplier>[] = [
    {
      key: 'name',
      label: t('desk.col.supplier'),
      // v1.15: the name its share of the table (three columns shared what was left alike — names cut at a dozen letters)
      width: '20%',
      sort: (s) => s.name.toLowerCase(),
      cell: (s) => (
        <span className="supplier-name">
          <span className="supplier-name-text dt-main" title={s.name}>{s.name}</span>
          {ranked?.top.suppliers.has(s.id) && <IconPinFilled size={14} className="wa-row-top" aria-label={t('wa.top.label')} data-supplier-top />}
          <StarsPill s={s} know={ranked?.know.get(s.id)} />
        </span>
      ),
    },
    { key: 'phone', label: t('desk.col.phone'), cell: (s) => (s.phone ? formatPhone(s.phone) : ''), sort: (s) => s.phone ?? '', muted: true, nowrap: true, width: 150 },
    { key: 'region', label: t('suppliers.region'), cell: (s) => <span className="dt-clip">{regionLabel(regionOfS(s), lang)}</span>, sort: (s) => regionLabel(regionOfS(s), lang) || '~', muted: true, width: 170 },
    // v1.15: the countries of its parts first, then its makes — one column (a column of its own left the names no room)
    {
      key: 'makes',
      label: t('desk.col.makes'),
      cell: (s) => <span className="dt-clip">{s.service ? t('suppliers.contractor') : [originWords(filter.facts.origins.get(s.id)?.list, t), s.makes?.join(', ')].filter(Boolean).join(' · ')}</span>,
      // by its first country (those without — after), then its makes
      sort: (s) => {
        const first = filter.facts.origins.get(s.id)?.list[0];
        return s.service ? '~' : `${String(first ? ORIGINS.indexOf(first) : 98).padStart(2, '0')}${s.makes?.join(', ') ?? ''}`;
      },
    },
    { key: 'parts', label: t('desk.col.part'), cell: (s) => <span className="dt-clip">{s.parts}</span>, sort: (s) => s.parts ?? '', muted: true },
    { key: 'jobs', label: t('desk.col.jobs'), cell: (s) => useOf(ranked!.use, s.id).jobs || '', sort: (s) => useOf(ranked!.use, s.id).jobs, desc: true, align: 'right', width: 84 },
    // v1.06: its invoices read
    { key: 'papers', label: t('papers.short'), cell: (s) => useOf(ranked!.use, s.id).papers || '', sort: (s) => useOf(ranked!.use, s.id).papers, desc: true, align: 'right', width: 84 },
    { key: 'contact', label: '', cell: (s) => contact(s, 34), align: 'right', width: 136 },
  ];
  return (
    <Stack gap="md">
      {cardPick.inputs}
      {phone ? (
        <>
          {/* v1.74: the card first — the way new suppliers come (the camera, front and back; a hold — the phone's photos) */}
          <div className="suppliers-card-row">{cardButton(true)}</div>
          <Group gap={8} wrap="nowrap" className="suppliers-actions">
            <Button variant="default" leftSection={<IconPlus size={18} />} onClick={() => setEdit({})} style={{ flex: 1 }} aria-label={t('parts.addSupplier')}>
              {t('suppliers.new')}
            </Button>
            <SupplierBookActions />
          </Group>
          {(all.length > 6 || q) && <SearchField value={q} onChange={setQ} placeholder={t('suppliers.search')} />}
        </>
      ) : (
        // A PC (v0.72): one row of tools over the table — the search at its start, the buttons as wide as their words
        // at its end, the main one last (not two buttons across half the window).
        <div className="desk-toolrow">
          {(all.length > 6 || q) && (
            <div className="desk-toolrow-search">
              <SearchField value={q} onChange={setQ} placeholder={t('suppliers.search')} />
            </div>
          )}
          <div className="desk-toolrow-end">
            <SupplierBookActions />
            {cardButton(false)}
            <Button leftSection={<IconPlus size={18} />} onClick={() => setEdit({})} aria-label={t('parts.addSupplier')}>
              {t('suppliers.new')}
            </Button>
          </div>
        </div>
      )}
      {/* v1.06: a part (and a car) searched — who sold it to the garage, for how much, when; asked again in one tap */}
      <BoughtSearch found={bought} onOpen={setEdit} />
      {all.length > 6 && <SupplierFilters all={all} api={filter} />}
      {all.length === 0 ? (
        <EmptyState icon={IconTruck} title={t('parts.noSuppliers')} />
      ) : !phone ? (
        list.length > 0 && <DataTable rows={list} columns={cols} rowKey={(s) => s.id} onRow={setEdit} initialSort={{ key: 'rank', dir: 1 }} label={t('nav.suppliers')} page />
      ) : (
        groups.map((g) => (
          <div key={g.key} className="supplier-group" data-region={g.key}>
            <div className="group-title">
              {g.key === NO_REGION ? t('suppliers.noRegion') : emirateName(g.key, lang)}
              <span className="count">{g.total}</span>
            </div>
        <List>
          {g.rows.map((s) => (
            <SupplierRow key={s.id} s={s} area={regionOfS(s)?.area} jobs={useOf(ranked!.use, s.id).jobs} papers={useOf(ranked!.use, s.id).papers} know={ranked!.know.get(s.id)} top={ranked!.top.suppliers.has(s.id)} origins={filter.facts.origins.get(s.id)?.list} onOpen={setEdit} />
          ))}
        </List>
          </div>
        ))
      )}
      {phone && shown.more()}
      {list.length === 0 && all.length > 0 && !bought?.hits.length && (
        <Text c="dimmed" ta="center" size="sm">
          {t('suppliers.notFound')}
        </Text>
      )}
      <SheetFor value={edit}>
        {(s, o) => (
          <SupplierSheet
            opened={o}
            supplier={s}
            cardSides={sides}
            autoSave
            onClose={() => {
              setEdit(null);
              setSides(undefined);
            }}
            onExisting={setEdit}
          />
        )}
      </SheetFor>
      {cam && (
        <CardCamera
          onDone={(files) => {
            setCam(false);
            // the camera's own step in the history gone first — then the sheet takes one of its own
            afterLayer(() => fromCard(files));
          }}
          onClose={() => setCam(false)}
        />
      )}
    </Stack>
  );
}
