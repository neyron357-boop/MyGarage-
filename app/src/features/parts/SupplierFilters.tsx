import { IconCar, IconMapPin, IconPackage, IconWorld } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ORIGINS, originsOf, type SupplierOrigins } from '../../domain/carOrigin';
import { EMIRATES } from '../../domain/plates';
import { partsType, regionOf, type Region } from '../../domain/supplierTidy';
import type { Lang, Supplier } from '../../domain/types';
import { Later } from '../../ui/firstRows';
import { useLang, usePhone } from '../../ui/hooks';

/*
 * The supplier base by region, make and kind — new or used since v0.60.2 (v0.60, the user: «больше 1000 контактов… по регионам разделены… фильтр по
 * маркам и тд»): rows of chips with how many each holds — the emirate (then its areas), the make, what they sell. A tap
 * picks, a tap on the picked one lets go. Where a supplier is and what it is about are read, not stored
 * (domain/supplierTidy.ts `regionOf`, `kindsOf`).
 */

export const NO_REGION = '?';

export function emirateName(code: string, lang: Lang): string {
  const e = EMIRATES.find((x) => x.code === code);
  return e ? (lang === 'ru' ? e.ru : e.en) : code;
}

/** A supplier's place in words: «Шарджа · Industrial Area 4». */
export function regionLabel(r: Region | undefined, lang: Lang): string {
  if (!r?.emirate) return '';
  return [emirateName(r.emirate, lang), r.area].filter(Boolean).join(' · ');
}

export interface SupplierFilter {
  region: string;
  area: string;
  /** v1.15: the country of the parts (Japanese, Korean…). */
  origin: string;
  make: string;
  /** New or used (v0.60.2: the only two kinds of parts suppliers). */
  type: string;
}

const counted = (keys: string[]) => {
  const m = new Map<string, number>();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};

/** What a supplier's card says of itself, read when asked and kept while its words are the same (v1.108: a thousand cards a look). */
interface Read {
  words: string;
  region?: Region;
  type?: { is: Supplier['condition'] };
  origins?: SupplierOrigins;
}
const kept = new Map<string, Read>();
function readOf(s: Supplier, seen: string[]): Read {
  const cell = (k: string) => s.book?.contact?.[k]?.v;
  const words = [s.name, s.nameAr, s.address, s.phone, s.condition, s.service, s.origins, s.makes, seen, cell('Эмират'), cell('Геозона'), cell('Район / адрес'), cell('Категории')].join('\u0000');
  const had = kept.get(s.id);
  if (had?.words === words) return had;
  const fresh: Read = { words };
  kept.set(s.id, fresh);
  return fresh;
}

/**
 * The filters' state and what they let through; each supplier's region, kinds and countries read once a list — when first asked for
 * (v1.108: a list opened asks only the regions of all and the countries of the rows in sight). `seen` (v1.15) — the makes a supplier
 * is known for besides its card (its chat's, those bought from it): its countries are read from them too.
 */
export function useSupplierFilter(all: Supplier[] | undefined, seen?: (s: Supplier) => string[]) {
  const [f, setF] = useState<SupplierFilter>({
    region: '',
    area: '',
    origin: '',
    make: '',
    type: '',
  });
  const facts = useMemo(() => {
    const reads = new Map<string, Read>();
    const of = (s: Supplier): Read => {
      let r = reads.get(s.id);
      if (!r) reads.set(s.id, (r = readOf(s, seen?.(s) ?? [])));
      return r;
    };
    return {
      region: (s: Supplier): Region => (of(s).region ??= regionOf(s)),
      type: (s: Supplier): Supplier['condition'] => (of(s).type ??= { is: partsType(s) }).is,
      origins: (s: Supplier): SupplierOrigins => (of(s).origins ??= originsOf(s, seen?.(s))),
    };
  }, [all, seen]);
  const pass = (s: Supplier, skip?: keyof SupplierFilter) => {
    if (skip !== 'region' && f.region && (facts.region(s).emirate ?? NO_REGION) !== f.region) return false;
    if (skip !== 'area' && skip !== 'region' && f.area && facts.region(s).area !== f.area) return false;
    if (skip !== 'origin' && f.origin && !facts.origins(s).list.includes(f.origin as never)) return false;
    if (skip !== 'make' && f.make && !s.makes?.includes(f.make)) return false;
    // «both» is one of the new and one of the used
    if (skip !== 'type' && f.type && ![f.type, 'both'].includes(facts.type(s) ?? '')) return false;
    return true;
  };
  return {
    f,
    setF,
    facts,
    pass,
    on: !!(f.region || f.area || f.origin || f.make || f.type),
  };
}

type FilterApi = ReturnType<typeof useSupplierFilter>;

/** The rows of chips — on a phone right after the list's first view (v1.108: they count the whole base), their place kept for them. */
export function SupplierFilters(p: { all: Supplier[]; api: FilterApi }) {
  const phone = usePhone();
  return (
    <Later when={phone} meanwhile={<FiltersPlace />}>
      <FilterRows {...p} />
    </Later>
  );
}

function FiltersPlace() {
  return (
    <div className="supplier-filters" aria-hidden style={{ visibility: 'hidden' }}>
      {[0, 1, 2, 3].map((n) => (
        <div key={n} className="chip-row">
          <span className="chip">·</span>
        </div>
      ))}
    </div>
  );
}

function FilterRows({ all, api }: { all: Supplier[]; api: FilterApi }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { f, setF, facts, pass } = api;
  // Each row counts what the other rows let through: a make's number is in the region picked.
  const regionRow = counted(all.filter((s) => pass(s, 'region')).map((s) => facts.region(s).emirate ?? NO_REGION));
  const areaRow = f.region ? counted(all.filter((s) => pass(s, 'area')).flatMap((s) => facts.region(s).area ?? [])) : [];
  // v1.15: the countries, in the order shops are spoken of (those no supplier has — left out)
  const originRow = ORIGINS.map((o) => [o, all.filter((s) => pass(s, 'origin') && facts.origins(s).list.includes(o)).length] as const).filter(([, n]) => n > 0);
  const makeRow = counted(all.filter((s) => pass(s, 'make')).flatMap((s) => s.makes ?? [])).slice(0, 24);
  const typeRow = (['new', 'used'] as const).map((k) => [k, all.filter((s) => pass(s, 'type') && [k, 'both'].includes(facts.type(s) ?? '')).length] as const);
  const chip = (key: string, label: string, n: number | undefined, active: boolean, onClick: () => void) => (
    <button key={key} type="button" className="chip" data-active={active} onClick={onClick}>
      {label}
      {n !== undefined && <span className="chip-count tnum">{n}</span>}
    </button>
  );
  const pick = (k: keyof SupplierFilter, v: string) =>
    setF((x) => ({
      ...x,
      [k]: x[k] === v ? '' : v,
      ...(k === 'region' ? { area: '' } : {}),
    }));
  return (
    <div className="supplier-filters" data-supplier-filters>
      <div className="chip-row" aria-label={t('suppliers.region')} data-filter="region">
        <IconMapPin size={18} className="filter-icon" aria-hidden />
        {chip('all', t('suppliers.allRegions'), undefined, !f.region, () => setF((x) => ({ ...x, region: '', area: '' })))}
        {regionRow.map(([code, n]) => chip(code, code === NO_REGION ? t('suppliers.noRegion') : emirateName(code, lang), n, f.region === code, () => pick('region', code)))}
      </div>
      {areaRow.length > 1 && (
        <div className="chip-row" aria-label={t('suppliers.area')} data-filter="area">
          {areaRow.map(([a, n]) => chip(a, a, n, f.area === a, () => pick('area', a)))}
        </div>
      )}
      {originRow.length > 0 && (
        <div className="chip-row" aria-label={t('suppliers.origin.title')} data-filter="origin">
          <IconWorld size={18} className="filter-icon" aria-hidden />
          {chip('all', t('suppliers.origin.all'), undefined, !f.origin, () => setF((x) => ({ ...x, origin: '' })))}
          {originRow.map(([o, n]) => chip(o, t(`suppliers.origin.${o}`), n, f.origin === o, () => pick('origin', o)))}
        </div>
      )}
      {makeRow.length > 0 && (
        <div className="chip-row" aria-label={t('suppliers.makes')} data-filter="make">
          <IconCar size={18} className="filter-icon" aria-hidden />
          {chip('all', t('suppliers.allMakes'), undefined, !f.make, () => setF((x) => ({ ...x, make: '' })))}
          {makeRow.map(([m, n]) => chip(m, m, n, f.make === m, () => pick('make', m)))}
        </div>
      )}
      <div className="chip-row" aria-label={t('suppliers.condition')} data-filter="type">
        <IconPackage size={18} className="filter-icon" aria-hidden />
        {chip('all', t('suppliers.allKinds'), undefined, !f.type, () => setF((x) => ({ ...x, type: '' })))}
        {typeRow.map(([k, n]) => chip(k, t(`suppliers.cond.${k}`), n, f.type === k, () => pick('type', k)))}
      </div>
    </div>
  );
}
