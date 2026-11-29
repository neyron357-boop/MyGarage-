import { db } from '../db/db';
import { nowIso } from '../domain/dates';
import { paperPhones, waTarget, waToCheck, type WaTarget } from '../domain/supplierWa';
import type { ReceiptRead } from '../domain/receipt';
import type { Supplier } from '../domain/types';
import { normalizePhone } from '../domain/phone';
import { shortSupplier } from '../domain/suppliers';
import { askAi, aiOn } from './ai';
import { mediaBlob } from './media';
import { picture } from './receipts';
import { waCall, waCan } from './whatsapp';

/*
 * A supplier's working WhatsApp, checked (v1.08; the rules — domain/supplierWa.ts): WhatsApp itself says whether a number is
 * on it (the garage's linked WhatsApp — the bridge's `/number`, the same question a message asks before it goes). Numbers are
 * asked one at a time, in their order, until one is on WhatsApp; each answer is kept on the supplier (two months a yes, two
 * weeks a no). None of them on it — its invoices are read once more for every number they print (the garage's AI, the
 * supplier's two newest papers), and those asked. Nothing is ever sent by a check.
 */

/** What WhatsApp says of a number: on it or not; none — it could not be asked (no server, WhatsApp not ready). */
export async function waHas(e164: string): Promise<boolean | undefined> {
  if (!waCan()) return undefined;
  try {
    const r = await waCall<{ ok?: boolean; chat?: string }>('number', { query: { phone: e164.replace(/\D/g, '') }, timeout: 40_000 });
    return !!r.ok;
  } catch {
    return undefined;
  }
}

const inFlight = new Map<string, Promise<WaTarget>>();

/**
 * The number a supplier's messages go to, made sure of: its numbers not asked lately asked, one at a time, until one is on
 * WhatsApp (kept as its WhatsApp); none — its invoices' numbers, once. `papers: false` — not its invoices.
 */
export function resolveSupplierWa(id: string, opts: { papers?: boolean } = {}): Promise<WaTarget> {
  const was = inFlight.get(id);
  if (was) return was;
  const p = (async () => {
    let s = await db.suppliers.get(id);
    if (!s) return { state: 'none' } as WaTarget;
    for (const n of waToCheck(s)) {
      const ok = await waHas(n);
      if (ok === undefined) break;
      const checks = { ...(s.waChecks ?? {}), [n]: { ok, at: nowIso() } };
      const patch: Partial<Supplier> = { waChecks: checks, ...(ok && s.waBy !== 'hand' ? { whatsapp: n, waBy: 'check' as const } : {}) };
      await db.suppliers.update(id, patch);
      s = { ...s, ...patch };
      if (ok) break;
    }
    let t = waTarget(s);
    if (t.state === 'none' && opts.papers !== false && !s.waPapersAt) {
      // its invoices' numbers, then those of a supplier of the base by the same name (the same shop kept twice: «Al Noor» and
      // «Al Noor Trading LLC (BR.1)»)
      const more = [...(await phonesFromPapers(s)), ...(await kinPhones(s))];
      await db.suppliers.update(id, { waPapersAt: nowIso(), ...(more.length ? { phones: [...new Set([...(s.phones ?? []), ...more])].slice(0, 12) } : {}) });
      if (more.length) {
        inFlight.delete(id);
        t = await resolveSupplierWa(id, { papers: false });
      }
    }
    return t;
  })().finally(() => inFlight.delete(id));
  inFlight.set(id, p);
  return p;
}

/**
 * Every number a supplier's invoices print (its two newest papers, read again by the garage's AI for their numbers) — the ones
 * it did not have (the numbers kept on a paper — without the AI; a paper read before v1.08 — read again only by the AI).
 */
export async function phonesFromPapers(s: Supplier): Promise<string[]> {
  const papers = (await db.papers.where('supplierId').equals(s.id).toArray())
    .filter((p) => p.state === 'done' || p.state === 'look')
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
    .slice(0, 2);
  const have = new Set([s.phone, s.whatsapp, ...(s.phones ?? [])].filter(Boolean));
  const out: string[] = [];
  for (const p of papers) {
    const known = p.phones ?? [];
    let found = known;
    // read again for its numbers — only by the garage's AI
    if (!known.length && aiOn()) {
      try {
        const blob = await mediaBlob(p.mediaId);
        if (!blob) continue;
        const read = await askAi<ReceiptRead>('receipt', { image: await picture(blob, 2048) }, `paper:${p.id}`, 120_000);
        found = paperPhones(read.vendorPhones, read.vendorPhone);
        if (found.length) await db.papers.update(p.id, { phones: found });
      } catch {
        continue;
      }
    }
    for (const n of found) if (!have.has(n) && !out.includes(n)) out.push(n);
  }
  return out;
}

/** A WhatsApp number set by hand (the manager knows it): messages go there, no check needed. None — the checked one again. */
export async function setSupplierWa(id: string, number: string | undefined): Promise<void> {
  if (!number?.trim()) {
    await db.suppliers.update(id, { whatsapp: undefined, waBy: undefined });
    return;
  }
  const { normalizePhone } = await import('../domain/phone');
  const n = normalizePhone(number) ?? number.trim();
  await db.suppliers.update(id, { whatsapp: n, waBy: 'hand' });
}

/**
 * The suppliers' WhatsApp made sure of, a few at a time in the background (the request sheet opening: those at its top) — one
 * after another, never two checks at once for one supplier.
 */
export async function resolveMany(ids: string[], limit = 8): Promise<void> {
  for (const id of ids.slice(0, limit)) {
    const s = await db.suppliers.get(id);
    if (!s || waTarget(s).state !== 'unknown') continue;
    await resolveSupplierWa(id, { papers: false });
  }
}

/**
 * «Проверить» on a supplier's card: every number it has asked again now (six at most) — each chip says what WhatsApp said; the
 * first on it is its WhatsApp (unless one was set by hand); none — its invoices' numbers, asked too. WhatsApp not ready — nothing
 * changes.
 */
export async function recheckSupplierWa(id: string): Promise<WaTarget> {
  const s = await db.suppliers.get(id);
  if (!s || !waCan()) return s ? waTarget(s) : { state: 'none' };
  const { waCandidates } = await import('../domain/supplierWa');
  const checks = { ...(s.waChecks ?? {}) };
  let first: string | undefined;
  for (const n of waCandidates(s).slice(0, 6)) {
    const ok = await waHas(n);
    if (ok === undefined) return waTarget(s);
    checks[n] = { ok, at: nowIso() };
    if (ok && !first) first = n;
  }
  const hand = s.waBy === 'hand';
  await db.suppliers.update(id, { waChecks: checks, ...(hand ? {} : first ? { whatsapp: first, waBy: 'check' as const } : { whatsapp: undefined, waBy: undefined }), waPapersAt: undefined });
  const now = (await db.suppliers.get(id))!;
  return waTarget(now).state === 'none' ? resolveSupplierWa(id) : waTarget(now);
}

/** The numbers of the base's other suppliers by the same short name (the same shop kept twice) — the ones it does not have. */
export async function kinPhones(s: Supplier): Promise<string[]> {
  const me = shortSupplier(s.name).toLowerCase();
  if (me.replace(/[^\p{L}\p{N}]/gu, '').length < 4) return [];
  const have = new Set([s.phone, s.whatsapp, ...(s.phones ?? [])].map((n) => normalizePhone(n ?? '')).filter(Boolean));
  const kin = (await db.suppliers.toArray()).filter((x) => x.id !== s.id && !x.archivedAt && shortSupplier(x.name).toLowerCase() === me);
  const out: string[] = [];
  for (const k of kin) for (const n of [k.whatsapp, k.phone, ...(k.phones ?? [])]) {
    const e = normalizePhone(n ?? '');
    if (e && !have.has(e) && !out.includes(e)) out.push(e);
  }
  return out;
}
