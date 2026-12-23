import { ActionIcon, Button, Group, Loader, Modal, SegmentedControl, Stack, Switch, Text, Textarea, TextInput } from '@mantine/core';
import { IconBrandWhatsapp, IconCamera, IconHistory, IconMapPin, IconPhone, IconPinFilled, IconPlus, IconStar, IconStarFilled, IconTruck, IconX } from '@tabler/icons-react';
import { garageSigner } from '../../domain/signature';
import { useLiveQuery } from 'dexie-react-hooks';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { db, uid } from '../../db/db';
import { CAR_MAKES, canonicalMake, POPULAR_MAKES } from '../../domain/carCatalog';

import { ORIGINS, originsOf, type Origin } from '../../domain/carOrigin';
import { keptMakeRules, pickMake } from '../../domain/supplierMakes';
import { formatPhone, normalizePhone } from '../../domain/phone';
import { alreadyInBase, cardName, phonesInText, shortSupplier, supplierMatches } from '../../domain/suppliers';
import { starsOf, useOf, type SupplierKnow } from '../../domain/supplierRank';
import { dayShort, dubaiDate, formatDate } from '../../domain/dates';
import { formatAed } from '../../domain/money';
import { supplierPaperStats } from '../../services/papers';
import { JOB_SUPPLIER_TABLES, suppliersRanked } from '../../services/supplierRank';
import { wholeTable } from '../../services/tableCache';
import { askAgain, askAgainText, paperIdOf, searchBoughtParts } from '../../services/priceBook';
import { InvoiceHits, useInvoicePhoto, useInvoiceSearch } from '../money/InvoiceSearch';
import { waCan } from '../../services/whatsapp';
import { replyTime, SupplierProfile } from '../whatsapp/WaParts';
import { StarsPill } from '../job/SupplierAsk';
import type { Supplier } from '../../domain/types';
import { supplierChatLink } from '../../domain/supplierBook';
import { whatsappUrl } from '../../services/messages';
import { archiveSupplier, saveSupplier, setSupplierCard } from '../../services/parts';
import { ContactTiles, EmptyState, FormRow, List, ListRow, MediaImage, Money, SearchField, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useCalmQuery } from '../../ui/calmQuery';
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

/** A make of the catalogue typed in full (any case) — as the catalogue spells it; anything else — none. */
const knownMake = (typed: string): string | undefined => {
  const q = typed.trim().toLowerCase();
  return q ? CAR_MAKES.find((m) => m.toLowerCase() === q) : undefined;
};

/**
 * A supplier's card as an iOS form: who, phone, new or used, contractor, the business card, makes, what they sell, map,
 * notes. Adding one (v0.24): the card photographed reads its number (and its name) by itself — several numbers are
 * offered as chips; one already in the base (the same number, the same name) is offered instead of a second one;
 * the number is kept as E.164. An existing one has its WhatsApp, Telegram and call on top.
 */
export function SupplierSheet({
  supplier,
  onClose,
  opened = true,
  onSaved,
  onExisting,
}: {
  supplier: Partial<Supplier> | null;
  onClose: () => void;
  opened?: boolean;
  /** Saved: the supplier as it is now (a new one picked by the sheet that opened this one). */
  onSaved?: (s: Supplier) => void;
  /** The one already in the base tapped instead (else it opens here). */
  onExisting?: (s: Supplier) => void;
}) {
  const { t } = useTranslation();
  // v1.70 (PC audit Г7): a PC adds the card's photo from a file — «Добавить визитку».
  const onPhone = usePhone();
  const { run, busy } = useAction();
  const [v, setV] = useState<Partial<Supplier>>({});
  const [make, setMake] = useState('');
  const [notMake, setNotMake] = useState('');
  const [kept, setKept] = useState<string[]>([]);
  const [fresh, setFresh] = useState<{ id: string; file: File; src: string }[]>([]);
  const [reading, setReading] = useState(false);
  const [found, setFound] = useState<string[]>([]);
  const all = useCalmQuery(['suppliers'], () => wholeTable(db.suppliers), [], 0);
  // What was bought from it (v0.38): its jobs, parts, returns, the last time — on its card.
  const ranked = useCalmQuery(JOB_SUPPLIER_TABLES, () => (supplier?.id ? suppliersRanked(wholeTable) : Promise.resolve(undefined)), [supplier?.id], 1000);
  const use = supplier?.id && ranked ? useOf(ranked.use, supplier.id) : undefined;
  const know = supplier?.id ? ranked?.know.get(supplier.id) : undefined;
  // v0.99 (audit Ч14): the card taken from the top of a new supplier's sheet — read as the strip's photo is.
  const addCard = useRef<(files: File[]) => void>(() => undefined);
  const cardPick = usePhotoPick((files) => addCard.current(files));
  // v1.98 (note #90: «не успеваю заполнить данные, как они исчезают через пару секунд»): the form starts again only when
  // the sheet opens or another supplier comes — not with every new object of the same one (WhatsApp's «В поставщики»
  // gives a fresh { name, phone } each time its page draws, and a busy account draws it every few seconds).
  const resetKey = supplier ? supplier.id ?? `new:${normalizePhone(supplier.phone ?? '') ?? supplier.phone ?? ''}` : null;
  const latest = useRef(supplier);
  latest.current = supplier;
  useEffect(() => {
    if (!opened) return; // closing: what was typed stays on the sheet as it leaves
    const s = latest.current;
    // Its number as it is read out: «+971 50 765 4321» (kept as E.164).
    setV(s?.phone ? { ...s, phone: formatPhone(normalizePhone(s.phone) ?? s.phone) } : s ?? {});
    setMake('');
    setNotMake('');
    setKept(s?.cardMediaIds ?? []);
    setFresh([]);
    setFound([]);
  }, [resetKey, opened]);
  if (!supplier) return null;
  const makes = v.makes ?? [];
  // v1.98 (note #86): a make is one it works with or one it is not for — never both (domain/supplierMakes.ts)
  const notMakes = v.notMakes ?? [];
  const toggleMake = (m: string) => setV({ ...v, ...pickMake(v, m, 'yes') });
  const toggleNotMake = (m: string) => setV({ ...v, ...pickMake(v, m, 'not') });
  const onlyThese = !!v.onlyMakes && makes.length > 0;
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
  const twin = !v.id && all ? alreadyInBase(all, v) : undefined;
  const openTwin = (s: Supplier) => {
    if (onExisting) return onExisting(s);
    setV(s.phone ? { ...s, phone: formatPhone(normalizePhone(s.phone) ?? s.phone) } : s);
    setKept(s.cardMediaIds ?? []);
    setFound([]);
  };
  /** The card photographed: its number and name, where they are not typed yet (several numbers — chips to pick). */
  const readCard = async (file: File) => {
    if (v.phone?.trim() && v.name?.trim()) return;
    setReading(true);
    try {
      const { readCardLines } = await import('../../services/vinReader');
      const lines = await readCardLines(file);
      const phones = phonesInText(lines.map((l) => l.text).join('\n'));
      const name = cardName(lines);
      setV((cur) => ({ ...cur, phone: cur.phone?.trim() || !phones[0] ? cur.phone : formatPhone(phones[0]), name: cur.name?.trim() || !name ? cur.name : name }));
      setFound(phones.length > 1 ? phones : []);
      if (phones.length || name) haptic('success');
    } catch (e) {
      console.error(e);
    } finally {
      setReading(false);
    }
  };
  addCard.current = (files) => {
    setFresh((f) => [...f, ...files.map((file) => ({ id: uid(), file, src: URL.createObjectURL(file) }))]);
    if (files[0]) void readCard(files[0]);
  };
  const save = () =>
    run(async () => {
      const phone = v.phone?.trim() ? normalizePhone(v.phone) ?? v.phone.trim() : undefined;
      const s = await saveSupplier({ ...v, name: v.name ?? '', phone, ...keptMakeRules(v), parts: v.parts?.trim() || undefined, locationUrl: v.locationUrl?.trim() || undefined, notes: v.notes?.trim() || undefined });
      if (fresh.length || kept.length !== (v.cardMediaIds ?? []).length) await setSupplierCard(s.id, kept, fresh.map((f) => f.file));
      haptic('light');
      setV((cur) => ({ ...cur, id: s.id }));
      onSaved?.(s);
      onClose();
    }, 'common.saved');
  const typed = v.phone?.trim() ? normalizePhone(v.phone) : null;
  const chat = v.id ? supplierChatLink(v) : undefined;
  return (
    <Modal opened={opened} onClose={onClose} title={v.id ? t('parts.editSupplier') : t('parts.addSupplier')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="lg">
        {v.id && (v.phone || chat) && <ContactTiles phone={v.phone ? typed ?? v.phone : ''} whatsappHref={chat} />}
        {!v.id && !kept.length && !fresh.length && (
          <Button size="lg" variant="light" leftSection={<IconCamera size={20} />} {...cardPick.handlers} onClick={() => !cardPick.consumeClick() && cardPick.camera()} data-card-shot>
            {t(onPhone ? 'suppliers.cardShot' : 'suppliers.cardShotDesk')}
          </Button>
        )}
        {cardPick.inputs}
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
            <TextInput aria-label={t('suppliers.name')} placeholder={t('suppliers.name')} value={v.name ?? ''} onChange={(e) => setV({ ...v, name: e.currentTarget.value })} w="100%" />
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
              onChange={(e) => setV({ ...v, phone: e.currentTarget.value })}
              rightSection={reading ? <Loader size={16} /> : undefined}
            />
          </FormRow>
          {/* v1.08: its WhatsApp — the number its messages go to, checked */}
          {supplier.id && <SupplierWaRow id={supplier.id} />}
          {found.length > 1 && (
            <div className="ios-row">
              <div className="chip-row wrap" aria-label={t('suppliers.card')} data-card-phones>
                {found.map((p) => (
                  <button key={p} type="button" className="chip" data-active={typed === p} onClick={() => setV({ ...v, phone: formatPhone(p) })}>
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
              onChange={(c) => setV({ ...v, condition: c as Supplier['condition'] })}
              data={(['new', 'used', 'both'] as const).map((c) => ({ value: c, label: t(`suppliers.cond.${c}`) }))}
            />
          </div>
          <FormRow label={t('suppliers.contractor')}>
            <Switch aria-label={t('suppliers.contractor')} checked={!!v.service} onChange={(e) => setV({ ...v, service: e.currentTarget.checked || undefined })} />
          </FormRow>
          {/* v1.113: it gives nothing on credit any more — «Заказать» warns when «В долг» is picked */}
          <FormRow label={t('suppliers.cashOnly')}>
            <Switch aria-label={t('suppliers.cashOnly')} checked={!!v.cashOnly} onChange={(e) => setV({ ...v, cashOnly: e.currentTarget.checked ? dubaiDate() : undefined })} data-cash-only />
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
            onAdd={(files) => {
              setFresh((f) => [...f, ...files.map((file) => ({ id: uid(), file, src: URL.createObjectURL(file) }))]);
              if (files[0]) void readCard(files[0]);
            }}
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
            onKeyDown={(e) => {
              // a make typed in full is not in the list (`typedOnly`) — Enter takes it (v1.98)
              const m = e.key === 'Enter' && !e.nativeEvent.isComposing ? knownMake(make) : undefined;
              if (!m) return;
              e.preventDefault();
              if (!makes.includes(m)) toggleMake(m);
              setMake('');
            }}
          />
          {/* v1.98 (note #86): its makes the only ones — not offered for a car of any other make */}
          {makes.length > 0 && (
            <div className="ios-group" style={{ marginTop: 8 }}>
              <FormRow label={t('suppliers.onlyMakes')}>
                <Switch aria-label={t('suppliers.onlyMakes')} checked={onlyThese} onChange={(e) => setV({ ...v, onlyMakes: e.currentTarget.checked || undefined })} data-only-makes />
              </FormRow>
            </div>
          )}
        </div>

        {/* v1.98 (note #86): the makes it is not for — never offered for such a car (found by its name, the reason said) */}
        {!onlyThese && (
          <div data-not-makes>
            <div className="group-title">
              {t('suppliers.notMakes')}
              {notMakes.length > 0 && <span className="count">{notMakes.length}</span>}
            </div>
            {notMakes.length > 0 && (
              <div className="chip-row wrap" aria-label={t('suppliers.notMakes')}>
                {notMakes.map((m) => (
                  <button key={m} type="button" className="chip" data-active style={{ '--chip-on': 'var(--mantine-color-red-filled)' } as React.CSSProperties} onClick={() => toggleNotMake(m)} data-not-make={m} aria-label={`${t('ask.notForMake', { make: m })} · ${t('common.delete')}`}>
                    <IconX size={14} stroke={2.4} aria-hidden />
                    {m}
                  </button>
                ))}
              </div>
            )}
            <Autocomplete
              mt={notMakes.length ? 'sm' : 0}
              aria-label={t('suppliers.notMakeAdd')}
              placeholder={t('suppliers.notMakeAdd')}
              data={CAR_MAKES.filter((m) => !notMakes.includes(m))}
              filter={typedOnly}
              limit={6}
              value={notMake}
              onChange={setNotMake}
              onOptionSubmit={(m) => {
                toggleNotMake(canonicalMake(m));
                setTimeout(() => setNotMake(''), 0);
              }}
              onKeyDown={(e) => {
                const m = e.key === 'Enter' && !e.nativeEvent.isComposing ? knownMake(notMake) : undefined;
                if (!m) return;
                e.preventDefault();
                if (!notMakes.includes(m)) toggleNotMake(m);
                setNotMake('');
              }}
              data-not-make-add
            />
          </div>
        )}

        <div className="ios-group">
          <div className="ios-row left">
            <Textarea
              aria-label={t('suppliers.parts')}
              placeholder={t('suppliers.partsHint')}
              autosize
              minRows={1}
              value={v.parts ?? ''}
              onChange={(e) => setV({ ...v, parts: e.currentTarget.value })}
              w="100%"
              rightSectionWidth={96}
              rightSection={supplier.guessed?.includes('parts') && v.parts === supplier.parts ? <span className="guess-mark" data-guessed="parts">{t('suppliers.guessed')}</span> : undefined}
            />
          </div>
          <div className="ios-row left">
            <TextInput aria-label={t('parts.location')} placeholder={t('suppliers.mapHint')} value={v.locationUrl ?? ''} onChange={(e) => setV({ ...v, locationUrl: e.currentTarget.value })} w="100%" />
          </div>
          <div className="ios-row left">
            <Textarea aria-label={t('common.notes')} placeholder={t('common.notes')} autosize minRows={1} value={v.notes ?? ''} onChange={(e) => setV({ ...v, notes: e.currentTarget.value })} w="100%" />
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
 * the invoice's photo (v1.77, the owner: «вбиваю позицию… а там карточка поставщика открывается, а не сам конкретный инвойс. Мне
 * нужна эта фотография»; a price said in WhatsApp, with no paper — the supplier's card, as before); «Спросить» — the question to
 * it in «Проверить и отправить» (sent only by the manager's tap).
 */
export function BoughtSearch({ found, onOpen }: { found?: Awaited<ReturnType<typeof searchBoughtParts>>; onOpen: (s: Supplier) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { run } = useAction();
  const settings = useSettings();
  const photo = useInvoicePhoto();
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
          const paper = found.papers?.get(paperIdOf(p) ?? '');
          return (
            <ListRow
              key={p.id}
              onClick={paper ? () => void photo.open({ source: 'paper', id: paper.id, mediaId: paper.mediaId, seller: sup?.name, date: paper.date }) : sup ? () => onOpen(sup) : undefined}
              left={
                paper ? (
                  <span className="invoice-hit-thumb">
                    <MediaImage id={paper.mediaId} h="100%" w="100%" radius="sm" />
                  </span>
                ) : (
                  <IconHistory size={20} stroke={1.9} color={near >= 2 ? 'var(--mantine-color-teal-6)' : 'var(--app-label-2)'} aria-hidden />
                )
              }
              title={
                <span className="bought-hit-name" data-bought-paper={paper?.id}>
                  {p.name || p.part}
                </span>
              }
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
                          window.open(whatsappUrl(sup.phone!, askAgainText(p, found.car, garageSigner(settings))), '_blank', 'noopener');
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
      {photo.node}
    </div>
  );
}

/**
 * The supplier list: a search over names, makes and what they sell; a tap opens the card, the phone
 * and WhatsApp are one tap from the row; one's own list comes in from Excel or CSV. The most used and best rated first
 * (v0.38), each with its stars and how many jobs it supplied.
 */
export function SuppliersTab() {
  const { t } = useTranslation();
  const ranked = useCalmQuery(JOB_SUPPLIER_TABLES, () => suppliersRanked(wholeTable), [], 1000);
  const all = ranked?.list;
  // Opened from the search: the supplier found is the one shown.
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [edit, setEdit] = useState<Partial<Supplier> | null>(null);
  const phone = usePhone();
  const lang = useLang();
  // v1.15: the makes it is known for besides its card (its chat's, those bought from it) — its countries are read from them too
  const seen = useCallback((x: Supplier) => (ranked ? [...(ranked.know.get(x.id)?.makes.map((m) => m.make) ?? []), ...Object.keys(useOf(ranked.use, x.id).makeJobs)] : []), [ranked]);
  const filter = useSupplierFilter(all, seen);
  // v1.06: the parts bought, searched with the same words (a part, a car)
  const bought = useScreenLiveQuery(() => (q.trim().length >= 3 ? searchBoughtParts(q) : Promise.resolve(undefined)), [q]);
  // v1.77: the other invoices with the part — the expenses' receipts, the papers with no price or no supplier (those above not again)
  const invoices = useInvoiceSearch(q.trim().length >= 3 ? q : '');
  const moreInvoices = useMemo(() => {
    if (!invoices) return undefined;
    const matches = invoices.matches.filter((m) => !(m.doc.source === 'paper' && bought?.papers.has(m.doc.id)));
    return { matches, total: invoices.total - (invoices.matches.length - matches.length) };
  }, [invoices, bought]);
  // Found by its name, makes, what it sells — or its number as said here (050…); by region, make and kind (v0.60).
  const list = (all ?? []).filter((s) => filter.pass(s) && supplierMatches(s, q, s.service ? t('suppliers.contractor') : ''));
  const regionOfS = filter.facts.region;
  // On the phone the list goes by emirate, the most suppliers first (an emirate picked — that one alone).
  const grouped = (() => {
    if (filter.f.region) return [{ key: filter.f.region, rows: list }];
    const by = new Map<string, Supplier[]>();
    for (const s of list) {
      const k = regionOfS(s).emirate ?? NO_REGION;
      const g = by.get(k);
      if (g) g.push(s);
      else by.set(k, [s]);
    }
    return [...by.entries()].sort((a, b) => (a[0] === NO_REGION ? 1 : b[0] === NO_REGION ? -1 : b[1].length - a[1].length)).map(([key, rows]) => ({ key, rows }));
  })();
  // v0.60.1 (1000+ suppliers made the screen hang): the rows drawn as the list is scrolled — the first thirty at once.
  const shown = useMoreRows(list.length, `${q}|${filter.f.region}|${filter.f.area}|${filter.f.origin}|${filter.f.make}|${filter.f.type}`, 20, 0, 10);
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
      cell: (s) => <span className="dt-clip">{s.service ? t('suppliers.contractor') : [originWords(filter.facts.origins(s).list, t), s.makes?.join(', ')].filter(Boolean).join(' · ')}</span>,
      // by its first country (those without — after), then its makes
      sort: (s) => {
        const first = filter.facts.origins(s).list[0];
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
      {phone ? (
        <>
          <Group gap={8} wrap="nowrap" className="suppliers-actions">
            <Button leftSection={<IconPlus size={18} />} onClick={() => setEdit({})} style={{ flex: 1 }} aria-label={t('parts.addSupplier')}>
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
            <Button leftSection={<IconPlus size={18} />} onClick={() => setEdit({})} aria-label={t('parts.addSupplier')}>
              {t('suppliers.new')}
            </Button>
          </div>
        </div>
      )}
      {/* v1.06: a part (and a car) searched — who sold it to the garage, for how much, when; asked again in one tap */}
      <BoughtSearch found={bought} onOpen={setEdit} />
      <InvoiceHits found={moreInvoices} q={q} mt={0} title={bought?.hits.length ? t('invoiceFind.more') : undefined} />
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
            <SupplierRow key={s.id} s={s} area={regionOfS(s).area} jobs={useOf(ranked!.use, s.id).jobs} papers={useOf(ranked!.use, s.id).papers} know={ranked!.know.get(s.id)} top={ranked!.top.suppliers.has(s.id)} origins={filter.facts.origins(s).list} onOpen={setEdit} />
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
      <SheetFor value={edit}>{(s, o) => <SupplierSheet opened={o} supplier={s} onClose={() => setEdit(null)} onExisting={setEdit} />}</SheetFor>
    </Stack>
  );
}
