// Made by app/scripts/owner-server.cjs from app/src/owner/server.ts (`npm run owner:server`). Not edited by hand.

// src/domain/dates.ts
var TZ = "Asia/Dubai";
var clockOffsetMs = 0;
var lastNow = 0;
function nowIso() {
  if (clockOffsetMs !== 0) return new Date(Date.now() + clockOffsetMs).toISOString();
  lastNow = Math.max(Date.now(), lastNow + 1);
  return new Date(lastNow).toISOString();
}
var dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
var partsFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false
});
function dubaiDate(iso = /* @__PURE__ */ new Date()) {
  return dayFmt.format(typeof iso === "string" ? new Date(iso) : iso);
}
function parts(iso) {
  const out = {};
  for (const p of partsFmt.formatToParts(new Date(iso))) out[p.type] = p.value;
  return out;
}
function formatDocDate(iso) {
  if (!iso) return "";
  const p = parts(iso);
  return `${p.day}/${p.month}/${p.year}, ${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
}
function dubaiTime(iso) {
  const p = parts(iso);
  return `${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
}
function daysBetween(from, to) {
  return Math.round(((/* @__PURE__ */ new Date(`${to}T12:00:00Z`)).getTime() - (/* @__PURE__ */ new Date(`${from}T12:00:00Z`)).getTime()) / 864e5);
}

// src/domain/money.ts
function roundFils(x) {
  const r = Math.sign(x) * Math.round(Math.abs(x));
  return r === 0 ? 0 : r;
}
var formatters = {};
function nf(_lang) {
  const key2 = "aed";
  if (!formatters[key2]) {
    formatters[key2] = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }
  return formatters[key2];
}
var defaultLang = "ru";
function formatAed(fils, lang = defaultLang, withCurrency = true) {
  const s = nf(lang).format(fils / 100).replace(/ /g, " ");
  return withCurrency ? `${s} AED` : s;
}

// src/domain/vat.ts
function vatOf(netFils, rateBp) {
  return roundFils(netFils * rateBp / 1e4);
}
function fromNet(netFils, rateBp) {
  const vat = vatOf(netFils, rateBp);
  return { net: netFils, vat, gross: netFils + vat };
}
function netFromGross(grossFils, rateBp) {
  return roundFils(grossFils * 1e4 / (1e4 + rateBp));
}
function fromGross(grossFils, rateBp) {
  const net = netFromGross(grossFils, rateBp);
  return { net, vat: grossFils - net, gross: grossFils };
}

// src/domain/items.ts
function itemTitle(item, lang) {
  return lineName((lang === "ru" ? item.titleRu || item.titleEn : item.titleEn || item.titleRu) || "", item.kind);
}
function lineName(name, kind) {
  return kind === "discount" ? name : name.toLocaleUpperCase("en");
}
function itemAmounts(item) {
  const before = amountsBeforeOff(item);
  const off = item.lineOff;
  if (!off || item.kind === "discount" || item.customerSupplied || before.gross <= 0) return before;
  const gross = Math.max(0, "pctBp" in off ? before.gross - roundFils(before.gross * Math.min(1e4, Math.max(0, off.pctBp)) / 1e4) : before.gross - Math.min(before.gross, Math.max(0, off.grossFils)));
  return item.vatRateBp > 0 ? fromGross(gross, item.vatRateBp) : fromNet(gross, 0);
}
function amountsBeforeOff(item) {
  if (item.customerSupplied) return fromNet(0, item.vatRateBp);
  const signed = (x) => item.kind === "discount" ? -Math.abs(x) : x;
  if (item.unitGrossFils !== void 0 && item.vatRateBp > 0) {
    return fromGross(signed(roundFils(item.qty * item.unitGrossFils)), item.vatRateBp);
  }
  return fromNet(signed(roundFils(item.qty * item.unitPriceFils)), item.vatRateBp);
}
function isAwaitingDisassembly(item) {
  return item.approvalState === "pending" && item.block === "B" && !!item.bChoice && item.bNeeded === void 0;
}
function isAwaitingClient(item) {
  return item.approvalState === "pending" && !isAwaitingDisassembly(item);
}

// src/domain/lineDetail.ts
function detailCaps(detail) {
  const d = (detail ?? "").trim();
  return d ? d.toLocaleUpperCase("en") : void 0;
}
var OLD_COPY = /aftermarket\s*\(\s*not\s+original\s*\)/gi;
function tidyDetail(detail) {
  return detailCaps((detail ?? "").replace(OLD_COPY, "Aftermarket"));
}
var WARRANTY = new RegExp("(?<![\\p{L}\\p{N}])(?:(?:WITH\\s+)?(\\d{1,2})\\s*(MONTHS?|MON|MTHS?|M|МЕС\\p{L}*|DAYS?|ДН\\p{L}*|ДЕН\\p{L}*|YEARS?|YRS?|ГОД\\p{L}*|ЛЕТ)\\s*(?:OF\\s+)?(?:WARRANTY|WARANTY|GUARANTEE|ГАРАНТИ\\p{L}*)|(?:WARRANTY|WARANTY|GUARANTEE|ГАРАНТИ\\p{L}*)\\s*:?\\s*(\\d{1,2})\\s*(MONTHS?|MON|MTHS?|M|МЕС\\p{L}*|DAYS?|ДН\\p{L}*|ДЕН\\p{L}*|YEARS?|YRS?|ГОД\\p{L}*|ЛЕТ)|NO\\s+(?:WARRANTY|GUARANTEE)|БЕЗ\\s+ГАРАНТИИ)(?![\\p{L}\\p{N}])", "iu");

// src/domain/invoice.ts
var buyerName = (c) => c.type === "company" && c.companyName ? c.companyName : c.name;
function invoiceBuyer(buyer, now) {
  if (!now) return buyer;
  const name = buyerName(now).trim();
  const had = buyer.name.trim();
  if (had && had.toLowerCase() !== name.toLowerCase()) return buyer;
  if (buyer.phone && buyer.phone !== now.phone) return buyer;
  const fill2 = {};
  if (!had && name) fill2.name = name;
  if (!buyer.phone && now.phone) fill2.phone = now.phone;
  if (!buyer.email?.trim() && now.email?.trim()) fill2.email = now.email.trim();
  if (!buyer.address?.trim() && now.address?.trim()) fill2.address = now.address.trim();
  return Object.keys(fill2).length ? { ...buyer, ...fill2 } : buyer;
}
function paidNet(payments) {
  let sum2 = 0;
  for (const p of payments) sum2 += p.kind === "refund" ? -p.amountFils : p.amountFils;
  return sum2;
}
function paidOnInvoice(inv, invoices, payments) {
  if (inv.type === "credit_note" || inv.status !== "issued" || inv.totalFils <= 0) return 0;
  if (activeInvoice(invoices)?.id !== inv.id) return 0;
  return Math.min(inv.totalFils, Math.max(0, paidNet(payments)));
}
function invoicePaidAt(inv, invoices, payments, order) {
  if (inv.type === "credit_note" || inv.status !== "issued" || inv.totalFils <= 0) return void 0;
  if (activeInvoice(invoices)?.id !== inv.id) return void 0;
  if (order.waived?.via === "owner") return order.waived.at;
  if (amountDue(0, invoices, payments) > 0) return void 0;
  return payments.filter((p) => p.kind !== "refund").map((p) => p.receivedAt).sort().at(-1) ?? inv.issuedAt;
}
function reissueDue(invoices) {
  return !activeInvoice(invoices) && (!!amendingInvoice(invoices) || invoices.some((i) => i.type === "credit_note" && i.status === "issued"));
}
function amendingInvoice(invoices) {
  return invoices.find((i) => i.type !== "credit_note" && i.status === "issued" && !!i.amending);
}
var invoiceSince = (inv) => inv.edits?.at(-1)?.at ?? inv.issuedAt;
function activeInvoice(invoices) {
  return invoices.filter((i) => i.type !== "credit_note" && i.status === "issued" && !i.amending).sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))[0];
}
function amountDue(approvedGross, invoices, payments) {
  const inv = activeInvoice(invoices);
  const base = inv ? inv.totalFils : approvedGross;
  return base - paidNet(payments);
}
function formatDocNumber(prefix, year, value) {
  return `${prefix}-${year}-${String(value).padStart(5, "0")}`;
}

// src/domain/discount.ts
var counted = (i) => i.approvalState === "draft" && !i.unconfirmed || i.approvalState === "pending" || i.approvalState === "approved";
function discountBase(items) {
  return items.filter((i) => counted(i) && i.kind !== "discount");
}
function discountLines(items) {
  return items.filter((i) => counted(i) && i.kind === "discount");
}
function grossOf(items) {
  return items.reduce((s, i) => s + itemAmounts(i).gross, 0);
}
function discountGross(spec, baseGross) {
  return "pctBp" in spec ? roundFils(baseGross * spec.pctBp / 1e4) : spec.grossFils;
}
var isOldDiscount = (off) => off.some((i) => i.approvalState !== off[0].approvalState || i.approvalState !== "draft" && !i.discountOf);
function ownLines(items) {
  const of2 = discountLines(items).find((i) => i.discountPctBp && i.discountOf)?.discountOf;
  return (line) => !of2 || of2.includes(line.id);
}
function discountOn(items, lines2) {
  const off = discountLines(items);
  const pctBp = off.find((i) => i.discountPctBp)?.discountPctBp;
  if (isOldDiscount(off)) return off.filter((i) => i.approvalState === "approved");
  if (!pctBp) return off.filter((i) => i.approvalState !== "pending");
  const ids = new Set(lines2.map((i) => i.id));
  const mine = ownLines(items);
  const own2 = discountBase(items).filter((i) => ids.has(i.id) && mine(i));
  return splitDiscount(own2, discountGross({ pctBp }, grossOf(own2))).map((p) => {
    const line = off.find((i) => i.vatRateBp === p.rateBp);
    return line && itemAmounts(line).gross === -p.grossFils ? line : { ...off[0], id: line?.id ?? `${off[0].id}:${p.rateBp}`, ...discountPrice(p) };
  });
}
function agreedGross(items) {
  const base = discountBase(items);
  const agreed = base.filter((i) => i.approvalState === "approved");
  const off = discountOn(items, agreed);
  const early = off.some((i) => i.approvalState === "draft" && !i.discountPctBp) && (base.length > agreed.length || discountOutgrows(items));
  return grossOf(agreed) + (early ? 0 : grossOf(off));
}
function discountOutgrows(items) {
  return -grossOf(discountLines(items).filter((i) => !i.discountPctBp)) > grossOf(discountBase(items));
}
function splitDiscount(base, grossOff) {
  const byRate = /* @__PURE__ */ new Map();
  for (const i of base) {
    const g = itemAmounts(i).gross;
    if (g > 0) byRate.set(i.vatRateBp, (byRate.get(i.vatRateBp) ?? 0) + g);
  }
  const total2 = [...byRate.values()].reduce((a, b) => a + b, 0);
  if (grossOff <= 0 || total2 <= 0) return [];
  const rates = [...byRate.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  let left = grossOff;
  const parts3 = [];
  rates.forEach(([rateBp, g], k) => {
    const share = k === rates.length - 1 ? left : Math.min(left, roundFils(grossOff * g / total2));
    left -= share;
    if (share > 0) parts3.push({ rateBp, grossFils: share });
  });
  return parts3;
}
function discountPrice(p) {
  return p.rateBp > 0 ? { unitPriceFils: netFromGross(p.grossFils, p.rateBp), unitGrossFils: p.grossFils, vatRateBp: p.rateBp } : { unitPriceFils: p.grossFils, unitGrossFils: void 0, vatRateBp: 0 };
}
function discountInTotals(lines2) {
  const discounts = lines2.filter((l) => l.kind === "discount");
  return {
    lines: lines2.filter((l) => l.kind !== "discount").map((line) => ({ line, discount: line.discountFils ?? 0, vat: line.vat, gross: line.gross })),
    discount: discounts.reduce((a, d) => a + d.gross, 0),
    vat: discounts.reduce((a, d) => a + d.vat, 0)
  };
}
function discountPctLabel(titles) {
  const m = titles.map((s) => /(\d+(?:[.,]\d+)?)\s?%/.exec(s)).find(Boolean);
  return m ? `${m[1].replace(",", ".")}%` : void 0;
}

// src/domain/suppliers.ts
var LEGAL = /* @__PURE__ */ new Set(["llc", "fze", "fzco", "fzc", "fz", "est", "establishment", "trading", "tr", "trd", "co", "company", "ltd", "limited", "general", "gen", "br", "branch"]);
function sellerKey(name) {
  return name.toLowerCase().replace(/\bl\.l\.c\.?/g, " llc ").split(/[^a-z0-9؀-ۿЀ-ӿ]+/).filter((w) => w && !LEGAL.has(w)).join("");
}
var TRADE = /* @__PURE__ */ new Set(["auto", "autos", "car", "cars", "spare", "spares", "part", "parts", "motor", "motors", "garage", "shop", "store", "used", "new", "al", "el", "the", "and", "for", "of"]);
function maybeOneSeller(a, b) {
  if (sellerKey(a) === sellerKey(b)) return true;
  const words = (s) => s.toLowerCase().split(/[^a-z0-9؀-ۿЀ-ӿ]+/).filter((w) => w.length >= 2 && !LEGAL.has(w) && !TRADE.has(w));
  if (/[؀-ۿ]/.test(a) !== /[؀-ۿ]/.test(b)) return true;
  const of2 = new Set(words(a));
  return words(b).some((w) => of2.has(w));
}

// src/domain/debts.ts
var DEFAULT_PAY_DAY = 15;
var billingOf = (c) => c?.billing ?? (c?.type === "company" ? "month" : "now");
var payDayOf = (c) => Math.min(31, Math.max(1, c?.payDay ?? DEFAULT_PAY_DAY));
function accountDue(month, payDay) {
  const [y, m] = month.split("-").map(Number);
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(payDay, last)).padStart(2, "0")}`;
}
var overdue = (due, today) => !!due && due < today;
function debtDueOf(j, c) {
  return billingOf(c) === "month" ? accountDue(dubaiDate(j.since).slice(0, 7), payDayOf(c)) : j.dueDate;
}
function debtTerms(d) {
  const customerId = d.customer.id;
  if (billingOf(d.customer) === "month")
    return d.months.map((m) => ({ customerId, due: accountDue(m.month, payDayOf(d.customer)), dueFils: m.dueFils, count: m.jobs.length + m.history.length, month: m.month, ...m.jobs[0] ? { orderId: m.jobs[0].order.id } : {} }));
  return d.cars.flatMap(
    (c) => c.jobs.flatMap((j) => {
      const due = debtDueOf(j, d.customer);
      return due ? [{ customerId, due, dueFils: j.dueFils, count: 1, orderId: j.order.id, vehicleId: c.vehicle.id, ...j.debtId ? { debtId: j.debtId } : {} }] : [];
    })
  );
}
var debtorLateDays = (d, today) => debtTerms(d).reduce((most, x) => overdue(x.due, today) ? Math.max(most, daysBetween(x.due, today)) : most, 0);
function orderDue(order, items, invoices, payments) {
  if (order.imported?.history) return 0;
  const due = amountDue(agreedGross(items), invoices, payments);
  return order.waived ? Math.min(0, due) : due;
}
var isCustomerDebt = (order, dueFils) => (order.stage === "delivered" || order.stage === "closed") && dueFils > 0;
var mayOwe = (o) => (o.stage === "delivered" || o.stage === "closed") && !o.imported?.history && !o.waived;
var debtSince = (order, active) => active?.issuedAt ?? order.deliveredAt ?? order.closedAt ?? order.createdAt;
function jobsOwing(s) {
  return s.orders.filter(mayOwe).flatMap((order) => {
    const inv = s.invoices.get(order.id) ?? [];
    const items = s.items.get(order.id) ?? [];
    const dueFils = orderDue(order, items, inv, s.payments.get(order.id) ?? []);
    if (!isCustomerDebt(order, dueFils)) return [];
    const signed = (s.debts.get(order.id) ?? []).filter((d) => d.status === "open").sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
    const active = activeInvoice(inv);
    const totalFils = active ? active.totalFils : agreedGross(items);
    return [{ order, dueFils, totalFils, since: debtSince(order, active), workedAt: order.arrivedAt ?? order.createdAt, dueDate: signed?.dueDate, ...signed?.id ? { debtId: signed.id } : {} }];
  });
}
var withPeople = (found, customers, vehicles) => found.flatMap((f) => {
  const customer = customers.get(f.order.customerId);
  const vehicle = vehicles.get(f.order.vehicleId);
  return customer && vehicle ? [{ ...f, customer, vehicle }] : [];
});
function historyLeft(invoices, incomes) {
  const paid = /* @__PURE__ */ new Map();
  for (const i of incomes) if (i.category === "debt" && !i.voidedAt) for (const p of i.historyParts ?? []) paid.set(p.invoiceId, (paid.get(p.invoiceId) ?? 0) + p.amountFils);
  return invoices.map((h) => ({ invoiceId: h.id, date: h.date, number: h.number, numberKind: h.numberKind, plate: h.plate, vehicleId: h.vehicleId, totalFils: h.totalFils, dueFils: h.totalFils - (paid.get(h.id) ?? 0) })).sort((a, b) => a.date.localeCompare(b.date) || a.invoiceId.localeCompare(b.invoiceId));
}
function historyDues(invoices, incomes) {
  return historyLeft(invoices, incomes).filter((d) => d.dueFils > 0);
}
function historyMonths(dues) {
  const by = /* @__PURE__ */ new Map();
  for (const d of dues) {
    const m = d.date.slice(0, 7);
    const x = by.get(m) ?? by.set(m, { month: m, dueFils: 0, dues: [] }).get(m);
    x.dueFils += d.dueFils;
    x.dues.push(d);
  }
  return [...by.values()].sort((a, b) => a.month.localeCompare(b.month));
}
var historyKey = (invoiceId) => `h:${invoiceId}`;
var historyKeyOf = (key2) => key2.startsWith("h:") ? key2.slice(2) : void 0;
var historySince = (date) => `${date}T00:00:00.000Z`;
var debtQueue = (jobs, history) => [
  ...jobs.map((j) => ({ key: j.order.id, dueFils: j.dueFils, since: j.since })),
  ...history.map((h) => ({ key: historyKey(h.invoiceId), dueFils: h.dueFils, since: historySince(h.date) }))
];
function debtMonths(jobs, history) {
  const months = /* @__PURE__ */ new Map();
  const at = (month) => months.get(month) ?? months.set(month, { month, dueFils: 0, jobs: [], history: [] }).get(month);
  for (const j of jobs) {
    const m = at(dubaiDate(j.since).slice(0, 7));
    m.jobs.push(j);
    m.dueFils += j.dueFils;
  }
  for (const h of history) {
    const m = at(h.date.slice(0, 7));
    m.history.push(h);
    m.dueFils += h.dueFils;
  }
  const out = [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
  for (const m of out) {
    m.jobs.sort((a, b) => a.since.localeCompare(b.since) || a.order.number - b.order.number);
    m.history.sort((a, b) => a.date.localeCompare(b.date) || a.invoiceId.localeCompare(b.invoiceId));
  }
  return out;
}
function groupDebts(jobs, history = []) {
  const by = /* @__PURE__ */ new Map();
  for (const j of jobs) {
    const d = by.get(j.customer.id) ?? { customer: j.customer, totalFils: 0, cars: [], history: [], months: [] };
    let car = d.cars.find((c) => c.vehicle.id === j.vehicle.id);
    if (!car) d.cars.push(car = { vehicle: j.vehicle, totalFils: 0, jobs: [] });
    car.jobs.push(j);
    car.totalFils += j.dueFils;
    d.totalFils += j.dueFils;
    by.set(j.customer.id, d);
  }
  for (const h of history) {
    if (!h.dues.length) continue;
    const d = by.get(h.customer.id) ?? { customer: h.customer, totalFils: 0, cars: [], history: [], months: [] };
    d.history = historyMonths(h.dues);
    d.totalFils += h.dues.reduce((a, x) => a + x.dueFils, 0);
    by.set(h.customer.id, d);
  }
  const name = (c) => (c.type === "company" && c.companyName ? c.companyName : c.name) || "";
  const out = [...by.values()];
  for (const d of out) {
    for (const c of d.cars) c.jobs.sort((a, b) => a.since.localeCompare(b.since) || a.order.number - b.order.number);
    d.cars.sort((a, b) => b.totalFils - a.totalFils || a.jobs[0].since.localeCompare(b.jobs[0].since));
    d.months = debtMonths(
      d.cars.flatMap((c) => c.jobs),
      d.history.flatMap((m) => m.dues)
    );
  }
  return out.sort((a, b) => b.totalFils - a.totalFils || name(a.customer).localeCompare(name(b.customer)));
}
function spread(amountFils, debts, first) {
  const firsts = new Set(typeof first === "string" ? [first] : first ?? []);
  const queue = [...debts].sort((a, b) => Number(firsts.has(b.key)) - Number(firsts.has(a.key)) || a.since.localeCompare(b.since) || a.key.localeCompare(b.key));
  let left = Math.max(0, Math.round(amountFils));
  const parts3 = [];
  for (const d of queue) {
    if (left <= 0) break;
    const take = Math.min(left, Math.max(0, d.dueFils));
    if (take <= 0) continue;
    parts3.push({ key: d.key, amountFils: take });
    left -= take;
  }
  return { parts: parts3, restFils: left };
}
function owedIndex(suppliers, lenders = []) {
  const byKey = /* @__PURE__ */ new Map();
  for (const s of suppliers) {
    const k = sellerKey(s.name);
    if (k.length >= 3 && (!byKey.has(k) || !s.archivedAt)) byKey.set(k, s);
  }
  return { lenders: new Map(lenders.map((l) => [l.id, l])), suppliers: new Map(suppliers.map((s) => [s.id, s])), byKey };
}
var APART_SINCE = "2026-12-24";
function payerAsShop(e, supplier) {
  if (!supplier || !e.vendor?.trim() || e.lenderId || e.owedSupplierId || e.owedName) return false;
  return e.method === "credit" && !!e.createdAt && e.createdAt < APART_SINCE && !maybeOneSeller(e.vendor, supplier.name);
}
function sellerOwed(e, idx) {
  const vendorKey = sellerKey(e.vendor ?? "");
  const by = e.supplierId ? idx.suppliers.get(e.supplierId) : void 0;
  const supplier = (payerAsShop(e, by) ? void 0 : by) ?? (vendorKey.length >= 3 ? idx.byKey.get(vendorKey) : void 0);
  if (supplier) return { key: `s:${supplier.id}`, name: supplier.name, phone: supplier.phone || void 0, supplier: { id: supplier.id, name: supplier.name, phone: supplier.phone } };
  if (vendorKey.length >= 3) return { key: `v:${vendorKey}`, name: e.vendor.trim() };
  return void 0;
}
function owedToOf(e, idx) {
  const lender = e.lenderId ? idx.lenders.get(e.lenderId) : void 0;
  if (lender) return { key: `l:${lender.id}`, name: lender.name, phone: lender.phone || void 0, lender: { id: lender.id, name: lender.name, phone: lender.phone } };
  const other = (e.method ?? "credit") === "credit" && (e.owedSupplierId || e.owedName) ? sellerOwed({ supplierId: e.owedSupplierId, vendor: e.owedName }, idx) : void 0;
  return other ?? sellerOwed({ supplierId: e.supplierId, vendor: e.vendor }, idx);
}
function shopBeside(e, owedTo) {
  const shop = e.vendor?.trim();
  if (!shop || !owedTo || !(e.lenderId || e.owedSupplierId || e.owedName || payerAsShop(e, owedTo.supplier))) return void 0;
  return sellerKey(shop) === sellerKey(owedTo.name) || shop.toLowerCase() === owedTo.name.trim().toLowerCase() ? void 0 : shop;
}
function groupCredits(list, suppliers, lenders = []) {
  const idx = owedIndex(suppliers, lenders);
  const groups = /* @__PURE__ */ new Map();
  const loose = [];
  for (const d of list) {
    const to = owedToOf(d.expense, idx);
    if (!to) {
      if (d.leftFils > 0) loose.push(d);
      continue;
    }
    const g = groups.get(to.key) ?? { ...to, credits: [], settled: [], leftFils: 0 };
    if (d.leftFils > 0) g.credits.push(d);
    else g.settled.push(d);
    g.leftFils += Math.max(0, d.leftFils);
    groups.set(to.key, g);
  }
  for (const [k, g] of groups) if (!g.credits.length) groups.delete(k);
  const creditors = [...groups.values()];
  const oldest = (a, b) => a.expense.date.localeCompare(b.expense.date) || a.expense.id.localeCompare(b.expense.id);
  for (const g of creditors) {
    g.credits.sort(oldest);
    g.settled.sort((a, b) => oldest(b, a));
  }
  return { creditors: creditors.sort((a, b) => b.leftFils - a.leftFils || a.name.localeCompare(b.name)), loose };
}
var creditLeft = (expense, paid) => expense.amountFils - paid.reduce((s, p) => s + (p.voidedAt ? 0 : p.amountFils), 0);

// src/domain/paperLines.ts
var paperLineText = (l) => l.qty !== 1 ? `${l.name} ×${l.qty}` : l.name;
function lineOfPiece(piece) {
  const m = piece.match(/^(.+?)\s×(\d+(?:[.,]\d+)?)$/);
  return m ? { name: m[1].trim(), qty: Number(m[2].replace(",", ".")) || 1 } : { name: piece, qty: 1 };
}
function paperOf(e) {
  const note = e.note?.trim() || void 0;
  if (e.lines?.length) return { note, lines: e.lines };
  if (!note || !e.receiptMediaId) return { note, lines: [] };
  const pieces = note.split(" · ").map((p) => p.trim());
  const no = /^#.{1,20}$/.test(pieces[0]) ? pieces.shift() : void 0;
  if (pieces.length < (no ? 1 : 2) || pieces.some((p) => !p || new RegExp("\\p{Ll}", "u").test(p))) return { note, lines: [] };
  return { note: no, lines: pieces.map(lineOfPiece) };
}
function expenseNoteLine(e) {
  const p = paperOf(e);
  return [p.note, ...p.lines.map(paperLineText)].filter(Boolean).join(" · ") || void 0;
}

// src/domain/payroll.ts
var POSITIONS = [
  { code: "mechanic", nameRu: "Механик", nameEn: "Mechanic", crew: true },
  {
    code: "electrician",
    nameRu: "Механик-электрик",
    nameEn: "Auto electrician",
    crew: true
  },
  { code: "ac", nameRu: "Кондиционерщик", nameEn: "AC technician", crew: true },
  {
    code: "body",
    nameRu: "Жестянщик-маляр",
    nameEn: "Denter & painter",
    crew: true
  },
  { code: "helper", nameRu: "Помощник механика", nameEn: "Helper", crew: true },
  { code: "washer", nameRu: "Мойщик", nameEn: "Car washer", crew: false },
  { code: "driver", nameRu: "Водитель", nameEn: "Driver", crew: false },
  { code: "manager", nameRu: "Менеджер", nameEn: "Manager", crew: false },
  {
    code: "accountant",
    nameRu: "Бухгалтер",
    nameEn: "Accountant",
    crew: false
  },
  // Before v1.25 every employee was offered as a mechanic — «Другое» too, so it still is.
  { code: "other", nameRu: "Другое", nameEn: "Other", crew: true }
];
var APP_CODES = new Set(POSITIONS.map((p) => p.code));
var machineNote = (p) => `${p.kind} ${p.month}`;

// src/domain/ledger.ts
var purseOf = (m) => m === "cash" ? "cash" : m === "outside" ? "outside" : m === "credit" ? "credit" : "card";
function openingCash(closings, cashStartFils = 0) {
  let first;
  for (const c of closings) if (!first || c.closedAt.localeCompare(first.closedAt) < 0) first = c;
  return first ? { fils: first.openingFils, locked: true } : { fils: cashStartFils, locked: false };
}
var sortKey = (date, recordedAt) => `${date}T${dubaiTime2(recordedAt)}`;
var dubaiTime2 = (iso) => {
  const d = new Date(new Date(iso).getTime() + 4 * 36e5);
  return d.toISOString().slice(11, 23);
};
var nudge = (at, ms) => {
  const next = new Date(Date.parse(`${at}Z`) + ms).toISOString().slice(0, 23);
  return next.slice(0, 10) === at.slice(0, 10) ? next : at;
};
function standByCounts(raw, movements, closings) {
  if (!closings.length) return;
  const made = new Map([...closings].sort((a, b) => a.closedAt.localeCompare(b.closedAt)).map((c, i) => [c.id, i]));
  const counts = /* @__PURE__ */ new Map();
  for (const line of raw) if (line.source === "closing") counts.set(line.date, [...counts.get(line.date) ?? [], { i: made.get(line.id), line, before: [], after: [] }]);
  for (const list of counts.values()) list.sort((a, b) => a.i - b.i);
  const holder = /* @__PURE__ */ new Map();
  for (const m of movements) {
    const at = m.closingId ? made.get(m.closingId) : Infinity;
    const r = entryRefOf(m);
    if (at !== void 0) holder.set(`${r.source} ${r.id}`, at);
  }
  for (const e of raw) {
    const day = e.source !== "closing" && e.purse === "cash" ? counts.get(e.date) : void 0;
    const h = day && holder.get(`${e.source} ${e.id}`);
    if (!day || h === void 0) continue;
    const held = day.find((c) => c.i >= h);
    const gone = day.filter((c) => c.i < h).at(-1);
    if (held && e.at > held.line.at) held.before.push(e);
    else if (gone && e.at <= gone.line.at) gone.after.push(e);
  }
  const byAt = (a, b) => a.at.localeCompare(b.at);
  for (const c of [...counts.values()].flat()) {
    c.before.sort(byAt).forEach((e, i) => e.at = nudge(c.line.at, i - c.before.length));
    c.after.sort(byAt).forEach((e, i) => e.at = nudge(c.line.at, i + 1));
  }
}
function expenseEntry(e) {
  const paper = paperOf(e);
  return {
    id: e.id,
    source: "expense",
    at: sortKey(e.date, e.createdAt),
    date: e.date,
    kind: "out",
    purse: purseOf(e.method),
    method: e.method,
    amountFils: e.amountFils,
    category: e.categoryId,
    note: [e.vendor, expenseNoteLine(e)].filter(Boolean).join(" · ") || void 0,
    vendor: e.vendor || void 0,
    expenseNote: paper.note,
    lines: paper.lines.length ? paper.lines : void 0,
    receiptMediaId: e.receiptMediaId,
    orderId: e.orderId,
    vehicleId: e.vehicleId,
    customerId: e.customerId,
    splitId: e.splitId,
    ...e.wayAsk ? { wayAsk: true } : {}
  };
}
var ownerWayOf = (r) => r.byOwner && r.method === "outside" ? { ownerWay: r.byOwner.way } : {};
function incomeEntry(i) {
  return {
    id: i.id,
    source: "income",
    at: sortKey(i.date, i.createdAt),
    date: i.date,
    kind: "in",
    purse: purseOf(i.method),
    method: i.method,
    amountFils: i.amountFils,
    category: i.category,
    note: i.note,
    orderId: i.orderId,
    vehicleId: i.vehicleId,
    customerId: i.customerId,
    ...i.arrived !== void 0 ? { arrived: i.arrived } : {},
    ...ownerWayOf(i)
  };
}
function noteBesides(e) {
  if (!e.owedTo?.trim() || !e.note) return e.note;
  for (const name of [e.owedTo.trim(), e.shop ? void 0 : e.vendor?.trim()]) {
    if (!name) continue;
    if (e.note === name) return void 0;
    if (e.note.startsWith(`${name} · `)) return e.note.slice(name.length + 3) || void 0;
  }
  return e.note;
}
function movementEntry(m) {
  const date = dubaiDate(m.at);
  return {
    id: m.id,
    source: "movement",
    at: sortKey(date, m.at),
    date,
    kind: m.direction,
    purse: "cash",
    method: "cash",
    amountFils: m.amountFils,
    category: m.reason,
    note: m.note,
    orderId: m.orderId
  };
}
function creditEntry(c, e) {
  return {
    id: c.id,
    source: "credit",
    at: sortKey(c.date, c.paidAt),
    date: c.date,
    kind: "out",
    purse: purseOf(c.method),
    method: c.method,
    amountFils: c.amountFils,
    category: "credit_payment",
    note: [e.vendor, c.note ?? expenseNoteLine(e)].filter(Boolean).join(" · ") || void 0,
    credit: { expenseId: e.id, categoryId: e.categoryId },
    orderId: e.orderId,
    vehicleId: e.vehicleId,
    customerId: e.customerId
  };
}
function voucherEntry(c) {
  return { id: c.id, source: "credit", at: sortKey(c.date, c.paidAt), date: c.date, kind: "out", purse: purseOf(c.method), method: c.method, amountFils: c.amountFils, category: "credit_payment", voucher: true, note: c.note };
}
function entryRefOf(m) {
  if (m.paymentId) return { source: "payment", id: m.paymentId };
  if (m.incomeId) return { source: "income", id: m.incomeId };
  if (m.expenseId) return { source: "expense", id: m.expenseId };
  if (m.creditPaymentId) return { source: "credit", id: m.creditPaymentId };
  return { source: "movement", id: m.id };
}
var salaryOf = (p) => ({ paymentId: p.id, employeeId: p.employeeId, kind: p.kind, month: p.month, signed: !!p.signatureMediaId });
function buildLedger(input) {
  const orders = new Map(input.orders.map((o) => [o.id, o]));
  const linkOf = (orderId, vehicleId, customerId) => {
    const o = orderId ? orders.get(orderId) : void 0;
    return { orderId, vehicleId: vehicleId ?? o?.vehicleId, customerId: customerId ?? o?.customerId };
  };
  const raw = [];
  for (const p of input.payments) {
    if (p.incomeId) continue;
    const date = dubaiDate(p.receivedAt);
    raw.push({
      id: p.id,
      source: "payment",
      at: sortKey(date, p.receivedAt),
      date,
      kind: p.kind === "refund" ? "out" : "in",
      purse: purseOf(p.method),
      method: p.method,
      amountFils: p.amountFils,
      category: p.kind === "refund" ? "refund" : p.kind === "prepayment" ? "prepayment" : "order",
      note: p.reference,
      ...linkOf(p.orderId, void 0, p.customerId),
      ...p.arrived !== void 0 ? { arrived: p.arrived } : {},
      ...ownerWayOf(p)
    });
  }
  for (const i of input.incomes) {
    if (i.voidedAt) continue;
    raw.push({ ...incomeEntry(i), ...linkOf(i.orderId, i.vehicleId, i.customerId) });
  }
  const expenses = new Map(input.expenses.map((e) => [e.id, e]));
  const paid = /* @__PURE__ */ new Map();
  const owed2 = (e) => {
    const to = input.owed ? owedToOf(e, input.owed) : void 0;
    const shop = shopBeside(e, to);
    return { owedTo: to?.name, ...shop ? { shop } : {} };
  };
  for (const c of input.creditPayments ?? []) if (!c.voidedAt) paid.set(c.expenseId, (paid.get(c.expenseId) ?? 0) + c.amountFils);
  const taken = /* @__PURE__ */ new Map();
  for (const c of input.creditPayments ?? []) if (c.voucherId && !c.voidedAt) taken.set(c.expenseId, [...taken.get(c.expenseId) ?? [], { date: c.date, fils: c.amountFils, of: c.voucherId }]);
  const salaries = new Map((input.salaries ?? []).filter((p) => p.expenseId).map((p) => [p.expenseId, p]));
  for (const e of input.expenses) {
    if (e.voidedAt) continue;
    const left = e.method === "credit" ? { leftFils: Math.max(0, e.amountFils - (paid.get(e.id) ?? 0)), ...taken.has(e.id) ? { vouchers: taken.get(e.id) } : {}, ...owed2(e) } : e.lenderId ? owed2(e) : {};
    const sp = salaries.get(e.id);
    const shown = sp && e.note === machineNote(sp) ? { ...e, note: void 0 } : e;
    raw.push({ ...expenseEntry(shown), ...left, ...linkOf(e.orderId, e.vehicleId, e.customerId), ...sp ? { salary: salaryOf(sp) } : {} });
  }
  for (const c of input.creditPayments ?? []) {
    if (c.voidedAt) continue;
    if (c.voucher) {
      raw.push({ ...voucherEntry(c), owedTo: input.owed && owedToOf(c.voucher, input.owed)?.name || c.voucher.vendor });
      continue;
    }
    const e = expenses.get(c.expenseId);
    if (!e || c.voucherId) continue;
    raw.push({ ...creditEntry(c, e), ...owed2(e), ...linkOf(e.orderId, e.vehicleId, e.customerId) });
  }
  for (const m of input.movements) {
    if (m.paymentId || m.expenseId || m.incomeId || m.creditPaymentId) continue;
    raw.push({ ...movementEntry(m), ...linkOf(m.orderId) });
  }
  for (const c of input.closings) {
    raw.push({
      id: c.id,
      source: "closing",
      // (yesterday's box counted this morning — v1.153: the last thing of its own day)
      at: dubaiDate(c.closedAt) === c.date ? sortKey(c.date, c.closedAt) : `${c.date}T23:59:59.999`,
      date: c.date,
      kind: c.diffFils < 0 ? "out" : "in",
      purse: "cash",
      amountFils: Math.abs(c.diffFils),
      category: "closing",
      note: c.comment,
      closing: { actualFils: c.actualFils, diffFils: c.diffFils, ...c.moved ? { moved: c.moved } : {} }
    });
  }
  standByCounts(raw, input.movements, input.closings);
  raw.sort((a, b) => a.at.localeCompare(b.at) || (a.source === "closing" ? 1 : 0) - (b.source === "closing" ? 1 : 0));
  let cash = input.cashStartFils;
  let card = input.cardStartFils;
  const entries = raw.map((r) => {
    if (r.purse === "cash") cash += r.kind === "in" ? r.amountFils : -r.amountFils;
    else if (r.purse === "outside" || r.purse === "credit") {
    } else if (r.kind === "in") card += r.amountFils;
    else if (r.category === "refund") card -= r.amountFils;
    return { ...r, cashAfter: cash, cardAfter: card };
  });
  return { entries, cash, card };
}

// src/domain/finance.ts
var IN_TYPES = ["customer_payment", "customer_deposit", "other_income", "owner_cash_advance", "internal_transfer", "cash_adjustment"];
var OUT_TYPES = ["operating_expense", "credit_repayment", "cash_returned_to_owner", "customer_refund", "internal_transfer", "cash_adjustment"];
var opKey = (source, id) => `${source}:${id}`;
function recordedAtOf(raw) {
  const out = /* @__PURE__ */ new Map();
  for (const p of raw.payments) out.set(opKey("payment", p.id), p.typedAt ?? p.receivedAt);
  for (const i of raw.incomes) out.set(opKey("income", i.id), i.createdAt);
  for (const e of raw.expenses) out.set(opKey("expense", e.id), e.createdAt);
  for (const c of raw.creditPayments) out.set(opKey("credit", c.id), c.paidAt);
  for (const m of raw.movements) out.set(opKey("movement", m.id), m.at);
  for (const c of raw.closings) out.set(opKey("closing", c.id), c.closedAt);
  return out;
}
var ownerTookOf = (orders) => orders.filter((o) => o.waived?.via === "owner" && o.waived.fils > 0).map((o) => ({ orderId: o.id, at: o.waived.at, fils: o.waived.fils, customerId: o.customerId, vehicleId: o.vehicleId }));
var customerTitle = (c) => c ? (c.type === "company" && c.companyName ? c.companyName : c.name) || void 0 : void 0;
var plainWords = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
function ownerSetupOf(settings, incomeCats) {
  const o = settings.owner;
  if (o?.confirmedAt) {
    const first = incomeCats.find((c) => o.categories?.includes(c.code));
    return { name: o.name || first?.nameEn || first?.nameRu || "", categories: o.categories ?? [], confirmed: !!o.categories?.length, decided: true };
  }
  const named = o?.name ? plainWords(o.name) : "";
  const looks = incomeCats.filter((c) => c.code === "emil" || !!named && (plainWords(c.nameEn) === named || plainWords(c.nameRu) === named));
  return { name: o?.name || looks[0]?.nameEn || looks[0]?.nameRu || "", categories: looks.map((c) => c.code), confirmed: false, decided: false };
}
var letters = (s) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
function near(a, b) {
  if (a === b) return true;
  if (a.length < 4 || b.length < 4 || a[0] !== b[0] || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
function namesSomeone(text, names) {
  if (!text) return false;
  const words = letters(text).split(" ").filter(Boolean);
  const wanted = names.map(letters).flatMap((n) => n.split(" ")).filter((w) => w.length >= 3);
  return words.some((w) => wanted.some((n) => near(w, n)));
}
var METHOD = (e) => e.purse === "cash" ? "cash" : e.purse === "outside" ? "not_recorded" : e.purse === "credit" ? "none" : e.method === "transfer" ? "transfer" : e.method === "cheque" ? "cheque" : "card";
var HOLDER = (e) => e.purse === "cash" ? "cash_box" : e.purse === "outside" ? "owner" : e.purse === "credit" ? "none" : "bank";
var advanceFor = (e) => e.purse === "card" ? "owner_bank_advance" : "owner_cash_advance";
function recordedType(e, ctx) {
  const outside = e.purse === "outside";
  switch (e.source) {
    case "payment":
      if (e.category === "refund") return { type: outside ? "owner_direct_payment" : "customer_refund", by: "recorded" };
      if (outside) return { type: "owner_direct_collection", by: "recorded" };
      return { type: e.category === "prepayment" ? "customer_deposit" : "customer_payment", by: "recorded" };
    case "income": {
      const ownerCat = ctx.owner.categories.includes(e.category);
      if (outside) return { type: "owner_direct_collection", by: "recorded" };
      if (e.category === "debt" || e.category === "service" || e.category === "sales") return { type: "customer_payment", by: "recorded" };
      if (ownerCat && ctx.owner.confirmed) return { type: advanceFor(e), by: "rule" };
      if (ownerCat) return { type: "other_income", by: "recorded", proposal: { type: advanceFor(e), why: "owner_category" } };
      if (e.purse === "cash" && e.amountFils < 100) return { type: "other_income", by: "recorded", proposal: { type: "cash_adjustment", why: "tiny" } };
      return { type: "other_income", by: "recorded" };
    }
    case "expense": {
      if (e.purse === "credit") return { type: "credit_purchase", by: "recorded" };
      if (outside) return { type: "owner_direct_payment", by: "recorded" };
      const code = ctx.expenseCodes.get(e.category);
      if (code === "debts") return { type: "credit_repayment", by: "recorded" };
      if (!e.salary && namesSomeone([e.vendor, e.expenseNote].filter(Boolean).join(" "), ctx.owner.names)) {
        return { type: "operating_expense", by: "recorded", proposal: { type: "cash_returned_to_owner", why: "owner_named" } };
      }
      return { type: "operating_expense", by: "recorded" };
    }
    case "credit":
      return { type: "credit_repayment", by: "recorded" };
    case "movement":
      switch (e.category) {
        case "collection":
          return { type: "cash_returned_to_owner", by: "recorded" };
        case "adjustment":
          return { type: "cash_adjustment", by: "recorded" };
        case "refund":
          return { type: "customer_refund", by: "recorded" };
        case "order_payment":
        case "debt_payment":
          return { type: "customer_payment", by: "recorded" };
        case "prepayment":
          return { type: "customer_deposit", by: "recorded" };
        case "credit":
        case "credit_payment":
          return { type: "credit_repayment", by: "recorded" };
        default:
          return { type: e.kind === "in" ? "other_income" : "operating_expense", by: "recorded" };
      }
    case "closing":
    default:
      return { type: "cash_adjustment", by: "recorded" };
  }
}
function handType(t, e) {
  if (t === "owner_cash_advance" || t === "owner_bank_advance") return e.kind === "in" && (e.purse === "cash" || e.purse === "card") ? advanceFor(e) : void 0;
  if (e.purse === "outside") return t === "owner_direct_payment" || t === "owner_direct_collection" ? t : void 0;
  if (e.purse === "credit") return t === "credit_purchase" ? t : void 0;
  if (e.kind === "in") return IN_TYPES.includes(t) ? t : void 0;
  return OUT_TYPES.includes(t) ? t : void 0;
}
function flowLine(type, kind, categoryCode, salary) {
  switch (type) {
    case "owner_cash_advance":
    case "owner_bank_advance":
      return "owner";
    case "customer_payment":
    case "customer_deposit":
      return kind === "in" ? "customers" : "refunds";
    case "customer_refund":
      return "refunds";
    case "other_income":
      return "other_in";
    case "cash_returned_to_owner":
      return "returned";
    case "credit_repayment":
      return "credit_repay";
    case "internal_transfer":
      return kind === "in" ? "transfer_in" : "transfer_out";
    case "cash_adjustment":
      return "adjust";
    default:
      if (kind === "in") return "other_in";
      if (salary || categoryCode === "salaries") return "staff";
      return categoryCode === "parts" ? "parts" : "workshop";
  }
}
function counterpartyOf(e, type, ctx) {
  if (type === "owner_cash_advance" || type === "owner_bank_advance") return ctx.tags.get(opKey(e.source, e.id))?.advance?.from || ctx.owner.names[0];
  if (type === "cash_returned_to_owner") return ctx.owner.names[0];
  if (e.salary) return ctx.employeeName?.(e.salary.employeeId);
  if (e.kind === "out") return e.owedTo || e.vendor || void 0;
  return e.customerId ? ctx.customerName?.(e.customerId) : void 0;
}
function classify(e, ctx) {
  const key2 = opKey(e.source, e.id);
  const tag = ctx.tags.get(key2);
  const rec = recordedType(e, ctx);
  const hand = tag?.type ? handType(tag.type, e) : void 0;
  const type = hand ?? rec.type;
  const recorded = ctx.recordedAt.get(key2);
  const time = recorded && dubaiDate(recorded) === e.date ? dubaiTime(recorded) : void 0;
  const signed = e.kind === "in" ? e.amountFils : -e.amountFils;
  const code = e.source === "expense" ? ctx.expenseCodes.get(e.category) : e.source === "credit" ? ctx.expenseCodes.get(e.credit?.categoryId ?? "") : e.source === "income" ? e.category : void 0;
  const canFund = e.kind === "out" && (e.purse === "cash" || e.purse === "card") && type !== "cash_adjustment" && type !== "internal_transfer";
  const funds = canFund ? (tag?.funds ?? []).filter((f) => f.fils > 0) : [];
  return {
    key: key2,
    source: e.source,
    id: e.id,
    date: e.date,
    at: e.at,
    time,
    writtenAt: ctx.writtenAt?.get(key2),
    kind: e.kind,
    amountFils: e.amountFils,
    cash: e.purse === "cash" ? signed : 0,
    bank: e.purse === "card" ? signed : 0,
    type,
    by: hand ? "hand" : rec.by,
    proposal: hand ? void 0 : rec.proposal,
    method: METHOD(e),
    holder: HOLDER(e),
    line: e.purse === "cash" ? e.closing ? "count" : flowLine(type, e.kind, code, !!e.salary) : void 0,
    counterparty: counterpartyOf(e, type, ctx),
    categoryId: e.source === "expense" ? e.category : e.source === "credit" ? e.credit?.categoryId : void 0,
    categoryCode: code,
    orderId: e.orderId,
    vehicleId: e.vehicleId,
    customerId: e.customerId,
    receipt: ctx.receipts.has(e.id) || !!e.receiptMediaId,
    funds,
    count: e.closing ? { actualFils: e.closing.actualFils, expectedFils: e.closing.actualFils - e.closing.diffFils, diffFils: e.closing.diffFils, why: e.note || tag?.why || void 0 } : void 0,
    entry: e
  };
}
function ownerTookOp(o, ctx) {
  const date = dubaiDate(o.at);
  return {
    key: opKey("owner_took", o.orderId),
    source: "owner_took",
    id: o.orderId,
    date,
    at: `${date}T${dubaiTime(o.at)}`,
    time: dubaiTime(o.at),
    writtenAt: o.at,
    kind: "in",
    amountFils: o.fils,
    cash: 0,
    bank: 0,
    type: "owner_direct_collection",
    by: "recorded",
    method: "not_recorded",
    holder: "owner",
    counterparty: o.customerId ? ctx.customerName?.(o.customerId) : void 0,
    orderId: o.orderId,
    vehicleId: o.vehicleId,
    customerId: o.customerId,
    receipt: false,
    funds: []
  };
}
function financeOps(entries, ctx, tookByOwner = []) {
  const ops = [...entries.map((e) => classify(e, ctx)), ...tookByOwner.filter((o) => o.fils > 0).map((o) => ownerTookOp(o, ctx))];
  const rec = (o) => ctx.recordedAt.get(o.key) ?? "";
  return ops.sort(
    (a, b) => a.at.localeCompare(b.at) || Number(a.source === "closing") - Number(b.source === "closing") || rec(a).localeCompare(rec(b)) || a.key.localeCompare(b.key)
  );
}

// src/domain/flow.ts
var billable = (i) => i.kind !== "discount";
var isToSend = (i) => i.approvalState === "draft" && !i.unconfirmed;
function liveLines(items) {
  const live = items.filter((i) => isToSend(i) || i.approvalState === "pending" || i.approvalState === "approved");
  return live.some(billable) ? live.filter((i) => billable(i) || itemAmounts(i).gross !== 0) : [];
}
function nothingToBill(items) {
  return !liveLines(items).some((i) => billable(i) && itemAmounts(i).gross !== 0);
}

// src/domain/lineGroups.ts
var adviceGroup = (order) => order.lineGroups?.find((g) => g.advice);
function adviceLines(order, items) {
  const g = adviceGroup(order);
  if (!g) return [];
  return items.filter((i) => i.group === g.id && i.kind !== "discount" && i.approvalState === "draft").sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.createdAt.localeCompare(b.createdAt));
}

// src/domain/plates.ts
var EMIRATES = [
  { code: "DXB", en: "Dubai", ru: "Дубай" },
  { code: "SHJ", en: "Sharjah", ru: "Шарджа" },
  { code: "AUH", en: "Abu Dhabi", ru: "Абу-Даби" },
  { code: "AJM", en: "Ajman", ru: "Аджман" },
  { code: "RAK", en: "Ras Al Khaimah", ru: "Рас-эль-Хайма" },
  { code: "UAQ", en: "Umm Al Quwain", ru: "Умм-эль-Кайвайн" },
  { code: "FUJ", en: "Fujairah", ru: "Фуджейра" }
];
function normalizePlatePart(s) {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, "");
}
function normalizePlate(p) {
  return { emirate: p.emirate, code: normalizePlatePart(p.code), number: normalizePlatePart(p.number) };
}
function emirateName(e, lang) {
  const found = EMIRATES.find((x) => x.code === e);
  return found ? found[lang] : e;
}
function hasPlate(p) {
  return !!p && !!normalizePlatePart(p.number ?? "");
}
function formatPlate(p, lang = "en") {
  const n = normalizePlate(p);
  if (!n.number) return "";
  return [emirateName(n.emirate, lang), n.code, n.number].filter(Boolean).join(" ");
}

// src/domain/invoicePage.ts
var aed = (fils) => `${fils < 0 ? "-" : ""}AED ${formatAed(Math.abs(fils), "en", false)}`;
var METHOD_EN = { cash: "Cash", card: "Card", transfer: "Bank transfer", cheque: "Cheque", outside: "Paid to the owner" };
var NUMBER_LABEL = { invoice: { en: "Invoice Number", ar: "رقم الفاتورة" }, credit: { en: "Credit Note Number", ar: "رقم الإشعار" } };
var plateText = (v) => {
  const p = normalizePlate(v.plate);
  return [p.code, p.number].filter(Boolean).join(/^\d+$/.test(p.code) ? " / " : " ");
};
var carShown = (v) => ({ name: [v.make, v.model].filter(Boolean).join(" "), plate: plateText(v), ...v.vin ? { vin: v.vin } : {} });
var netDiscount = (lines2) => lines2.filter((l) => l.kind === "discount").reduce((a, l) => a + l.net, 0) - lines2.filter((l) => l.kind !== "discount").reduce((a, l) => a + (l.discountFils ?? 0), 0);
var pctLabel = (lines2, titles) => lines2.some((l) => l.kind !== "discount" && l.discountFils) ? void 0 : discountPctLabel(titles);
function oneRate(lines2) {
  const rates = new Set(lines2.filter((l) => l.kind !== "discount").map((l) => l.vatRateBp));
  return rates.size === 1 ? [...rates][0] : void 0;
}
function invoicePageOf({ invoice: inv, original, invoices, payments, customer, vehicle, settings }, paidAt) {
  const credit = inv.type === "credit_note";
  const seller = { ...inv.seller, nameAr: inv.seller.nameAr ?? settings.nameAr, addressAr: inv.seller.addressAr ?? settings.addressAr };
  const head = {
    name: seller.name,
    address: seller.address ?? "",
    phone: seller.phone ?? "",
    nameAr: seller.nameAr,
    addressAr: seller.addressAr,
    docFooter: settings.docFooter,
    docFooterAr: settings.docFooterAr,
    ...settings.logoDataUrl ? { logoDataUrl: settings.logoDataUrl } : {}
  };
  const spread2 = discountInTotals(inv.lines);
  const rows = spread2.lines.map(({ line: l, discount, vat, gross }) => ({
    description: lineName(l.description, l.kind) + (l.customerSupplied ? " (customer supplied part)" : ""),
    detail: l.detail,
    price: l.unitPriceFils,
    ...l.section ? { section: l.section } : {},
    discount,
    vat,
    qty: l.qty,
    total: gross
  }));
  const discountLabel = pctLabel(inv.lines, inv.lines.filter((l) => l.kind === "discount").map((l) => l.description));
  const qty = inv.lines.filter((l) => l.kind !== "discount").reduce((a, l) => a + l.qty, 0);
  const methods = [...new Set(payments.filter((p) => p.kind !== "refund").map((p) => METHOD_EN[p.method]))].join(", ");
  const qrText = [seller.name, `TRN ${seller.trn || "-"}`, `${credit ? "Tax Credit Note" : "Tax Invoice"} ${inv.number}`, formatDocDate(inv.issuedAt), `Total ${aed(inv.totalFils)}`, `VAT ${aed(inv.vatFils)}`].join("\n");
  const paid = paidOnInvoice(inv, invoices, payments);
  return {
    head,
    seller,
    credit,
    numberLabel: credit ? NUMBER_LABEL.credit : NUMBER_LABEL.invoice,
    number: inv.number,
    ...original ? { reference: `${original.number}${inv.reason ? ` — ${inv.reason}` : ""}` } : {},
    dateText: formatDocDate(inv.issuedAt),
    // The buyer it was issued to; what that left blank — the job's customer now (added after the invoice).
    buyer: invoiceBuyer(inv.buyer, customer),
    car: carShown(vehicle),
    rows,
    qty,
    discount: netDiscount(inv.lines),
    discountLabel,
    vat: inv.vatFils,
    vatRateBp: oneRate(inv.lines),
    total: inv.totalFils,
    ...paid ? { paidFils: paid } : {},
    ...paidAt ? { paidAt } : {},
    ...methods ? { paymentMethod: methods } : {},
    ...settings.bankDetails ? { bankDetails: settings.bankDetails } : {},
    codes: { invoiceNo: inv.number, qrText }
  };
}
function adviceRows(order, items) {
  return adviceLines(order, items).map((i) => ({
    name: itemTitle(i, "en"),
    ...tidyDetail(i.detail) ? { detail: tidyDetail(i.detail) } : {},
    qty: i.qty || 1,
    ...i.unitPriceFils > 0 ? { gross: itemAmounts(i).gross } : {}
  }));
}
var adviceCar = (v) => [[v.make, v.model].filter(Boolean).join(" "), hasPlate(v.plate) ? formatPlate(v.plate, "en") : ""].filter(Boolean).join(" · ");
function documentName(what2, car) {
  const name = car ? [[car.make, car.model].filter(Boolean).join(" "), hasPlate(car.plate) ? formatPlate(car.plate, "en") : ""].filter(Boolean).join(" - ") : "";
  return `${[what2, name].filter(Boolean).join(" - ").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim()}.pdf`;
}
var givenAsIssued = (inv, invoices, payments, order, customer) => !invoicePaidAt(inv, invoices, payments, order) && invoiceBuyer(inv.buyer, customer) === inv.buyer && paidOnInvoice(inv, invoices, payments) <= 0;
var keptPdfHolds = (inv, m) => (!inv.edits?.length || m.createdAt >= invoiceSince(inv)) && (!m.name || m.name.startsWith(`${inv.number} `) || m.name === `${inv.number}.pdf`);

// src/domain/carCatalog.ts
var CAR_CATALOG = {
  Toyota: [
    "Land Cruiser",
    "Land Cruiser Prado",
    "Land Cruiser 70",
    "Camry",
    "Corolla",
    "Corolla Cross",
    "Yaris",
    "Yaris Cross",
    "RAV4",
    "Fortuner",
    "Hilux",
    "Hiace",
    "Coaster",
    "Avalon",
    "Rush",
    "Raize",
    "Innova",
    "Sequoia",
    "Tundra",
    "Tacoma",
    "4Runner",
    "FJ Cruiser",
    "Highlander",
    "Granvia",
    "C-HR",
    "Crown",
    "Supra",
    "GR86",
    "86",
    "Previa",
    "Sienna",
    "Avanza",
    "Veloz",
    "Urban Cruiser",
    "bZ4X",
    "Echo"
  ],
  Nissan: [
    "Patrol",
    "Patrol Safari",
    "Patrol Pickup",
    "Sunny",
    "Altima",
    "Maxima",
    "Sentra",
    "Kicks",
    "X-Trail",
    "Pathfinder",
    "Armada",
    "Navara",
    "Juke",
    "Qashqai",
    "Magnite",
    "Tiida",
    "Micra",
    "Murano",
    "Xterra",
    "Urvan",
    "370Z",
    "Z",
    "GT-R"
  ],
  Lexus: [
    "LX",
    "LX 570",
    "LX 600",
    "GX",
    "GX 460",
    "GX 550",
    "RX",
    "RX 350",
    "RX 500h",
    "NX",
    "NX 350",
    "UX",
    "ES",
    "ES 250",
    "ES 350",
    "IS",
    "IS 300",
    "LS",
    "LS 500",
    "GS",
    "RC",
    "LC",
    "LM",
    "TX",
    "LBX"
  ],
  Mitsubishi: ["Pajero", "Pajero Sport", "Montero", "L200", "Triton", "Lancer", "Lancer EX", "Attrage", "Mirage", "ASX", "Outlander", "Eclipse Cross", "Xpander", "Galant", "Canter"],
  Hyundai: [
    "Accent",
    "Elantra",
    "Sonata",
    "Azera",
    "Grandeur",
    "Tucson",
    "Santa Fe",
    "Creta",
    "Kona",
    "Venue",
    "Palisade",
    "i10",
    "Grand i10",
    "i20",
    "i30",
    "Veloster",
    "H-1",
    "Staria",
    "Ioniq 5",
    "Ioniq 6"
  ],
  Kia: [
    "Picanto",
    "Pegas",
    "Rio",
    "Cerato",
    "K5",
    "Optima",
    "Cadenza",
    "K8",
    "Soul",
    "Seltos",
    "Sonet",
    "Sportage",
    "Sorento",
    "Telluride",
    "Carnival",
    "Carens",
    "Mohave",
    "EV6",
    "EV9"
  ],
  Honda: ["Civic", "Accord", "City", "Jazz", "HR-V", "CR-V", "ZR-V", "Pilot", "Passport", "Odyssey"],
  Mazda: ["Mazda2", "Mazda3", "Mazda6", "CX-3", "CX-30", "CX-5", "CX-60", "CX-9", "CX-90", "MX-5", "BT-50"],
  Ford: [
    "F-150",
    "F-150 Raptor",
    "F-250",
    "Ranger",
    "Ranger Raptor",
    "Explorer",
    "Expedition",
    "Edge",
    "Escape",
    "Territory",
    "Everest",
    "Bronco",
    "Mustang",
    "Taurus",
    "Fusion",
    "Focus",
    "Fiesta",
    "Figo",
    "EcoSport",
    "Transit"
  ],
  Chevrolet: [
    "Tahoe",
    "Suburban",
    "Silverado",
    "Colorado",
    "Traverse",
    "Blazer",
    "Equinox",
    "Captiva",
    "Trailblazer",
    "Groove",
    "Spark",
    "Aveo",
    "Cruze",
    "Malibu",
    "Impala",
    "Caprice",
    "Lumina",
    "Camaro",
    "Corvette",
    "Express"
  ],
  GMC: ["Yukon", "Yukon XL", "Sierra", "Canyon", "Acadia", "Terrain", "Savana", "Hummer EV"],
  Cadillac: ["Escalade", "XT4", "XT5", "XT6", "CT4", "CT5", "CTS", "ATS", "SRX", "Lyriq"],
  Dodge: ["Charger", "Challenger", "Durango", "Journey", "Caliber", "Neon", "Ram"],
  RAM: ["1500", "1500 TRX", "2500", "3500"],
  Jeep: ["Wrangler", "Grand Cherokee", "Grand Cherokee L", "Cherokee", "Compass", "Renegade", "Gladiator", "Wagoneer", "Grand Wagoneer"],
  Chrysler: ["300", "300C", "Pacifica"],
  Lincoln: ["Navigator", "Aviator", "Nautilus", "Corsair", "MKZ", "MKX"],
  Hummer: ["H1", "H2", "H3"],
  "Mercedes-Benz": [
    "A-Class",
    "C-Class",
    "E-Class",
    "S-Class",
    "CLA",
    "CLS",
    "GLA",
    "GLB",
    "GLC",
    "GLE",
    "GLS",
    "G-Class",
    "G 63 AMG",
    "AMG GT",
    "SL",
    "V-Class",
    "Vito",
    "Sprinter",
    "Maybach S-Class",
    "EQE",
    "EQS"
  ],
  BMW: [
    "1 Series",
    "2 Series",
    "3 Series",
    "4 Series",
    "5 Series",
    "7 Series",
    "8 Series",
    "X1",
    "X2",
    "X3",
    "X4",
    "X5",
    "X6",
    "X7",
    "XM",
    "Z4",
    "M3",
    "M4",
    "M5",
    "i4",
    "i7",
    "iX"
  ],
  Audi: ["A3", "A4", "A5", "A6", "A7", "A8", "Q2", "Q3", "Q5", "Q7", "Q8", "RS6", "RS Q8", "TT", "R8", "e-tron", "e-tron GT"],
  Volkswagen: ["Golf", "Golf GTI", "Jetta", "Passat", "Polo", "Tiguan", "Touareg", "Teramont", "T-Roc", "Arteon", "Amarok", "Transporter", "Beetle", "ID.4"],
  Porsche: ["Cayenne", "Cayenne Coupe", "Macan", "Panamera", "911", "Taycan", "Cayman", "Boxster", "718"],
  "Land Rover": ["Range Rover", "Range Rover Sport", "Range Rover Velar", "Range Rover Evoque", "Defender", "Discovery", "Discovery Sport", "LR4"],
  Jaguar: ["F-Pace", "E-Pace", "I-Pace", "XF", "XE", "XJ", "F-Type"],
  Mini: ["Cooper", "Cooper S", "Countryman", "Clubman", "Paceman"],
  Volvo: ["XC40", "XC60", "XC90", "S60", "S90", "V60", "EX30"],
  Peugeot: ["208", "301", "308", "408", "508", "2008", "3008", "5008", "Partner", "Expert", "Boxer", "Landtrek"],
  Renault: ["Duster", "Symbol", "Logan", "Megane", "Koleos", "Captur", "Talisman", "Kwid", "Dokker", "Master"],
  Citroen: ["C3", "C4", "C5", "C5 Aircross", "Berlingo", "Jumpy"],
  Infiniti: ["QX80", "QX60", "QX56", "QX55", "QX50", "QX70", "FX35", "Q50", "Q60", "Q70"],
  Acura: ["MDX", "RDX", "TLX", "ZDX"],
  Suzuki: ["Swift", "Dzire", "Ciaz", "Baleno", "Ertiga", "Vitara", "Grand Vitara", "Jimny", "Fronx", "Celerio", "Alto", "S-Presso", "APV"],
  Subaru: ["Forester", "Outback", "XV", "Crosstrek", "Impreza", "Legacy", "WRX", "BRZ", "Ascent"],
  Isuzu: ["D-Max", "MU-X", "NPR", "NQR", "ELF"],
  MG: ["MG3", "MG4", "MG5", "MG6", "MG7", "ZS", "ZS EV", "HS", "RX5", "RX8", "GT", "One", "Whale"],
  Geely: ["Coolray", "Emgrand", "Tugella", "Monjaro", "Okavango", "Azkarra", "Starray", "Preface", "Geometry C"],
  Chery: ["Tiggo 2", "Tiggo 4", "Tiggo 4 Pro", "Tiggo 7", "Tiggo 7 Pro", "Tiggo 8", "Tiggo 8 Pro", "Arrizo 5", "Arrizo 6", "Arrizo 8"],
  Omoda: ["C5", "E5"],
  Jaecoo: ["J7", "J8"],
  Haval: ["H6", "H6 GT", "Jolion", "Dargo", "H9", "H2"],
  GWM: ["Wingle", "Poer", "Cannon"],
  Tank: ["300", "500"],
  Changan: ["Alsvin", "Eado", "CS35", "CS35 Plus", "CS55", "CS75", "CS85", "CS95", "UNI-K", "UNI-T", "UNI-V", "Hunter"],
  JAC: ["J7", "JS3", "JS4", "JS6", "S3", "T8"],
  Jetour: ["X70", "X70 Plus", "X90", "Dashing", "T1", "T2"],
  Exeed: ["LX", "TXL", "VX", "RX"],
  Hongqi: ["H5", "H9", "HS5", "HS7", "E-HS9"],
  GAC: ["GS3", "GS4", "GS8", "GA4", "GA6", "GA8", "Emkoo", "Empow", "M8"],
  BAIC: ["X35", "X55", "X7", "BJ40", "BJ60"],
  Bestune: ["T77", "T99", "B70"],
  BYD: ["Atto 3", "Seal", "Han", "Tang", "Song Plus", "Dolphin", "Qin Plus", "Shark"],
  Zeekr: ["001", "007", "X"],
  "Lynk & Co": ["01", "03", "05", "09"],
  Tesla: ["Model 3", "Model Y", "Model S", "Model X", "Cybertruck"],
  Polestar: ["2", "3", "4"],
  Genesis: ["G70", "G80", "G90", "GV60", "GV70", "GV80"],
  Bentley: ["Bentayga", "Continental GT", "Flying Spur", "Mulsanne"],
  "Rolls-Royce": ["Cullinan", "Ghost", "Phantom", "Wraith", "Dawn", "Spectre"],
  Lamborghini: ["Urus", "Huracan", "Aventador", "Revuelto"],
  Ferrari: ["Roma", "Portofino", "Purosangue", "296 GTB", "F8 Tributo", "SF90", "812", "488"],
  Maserati: ["Levante", "Ghibli", "Quattroporte", "Grecale", "MC20"],
  "Aston Martin": ["DBX", "DB11", "DB12", "Vantage", "DBS"],
  McLaren: ["720S", "750S", "Artura", "GT", "570S"],
  "Alfa Romeo": ["Giulia", "Stelvio", "Tonale"],
  Fiat: ["500", "Tipo", "Doblo", "Fiorino", "Ducato"],
  Opel: ["Corsa", "Astra", "Insignia", "Mokka", "Crossland", "Grandland"],
  Skoda: ["Octavia", "Superb", "Kodiaq", "Karoq", "Kamiq", "Rapid", "Fabia"],
  Fuso: ["Canter", "Rosa"],
  Hino: ["300", "500"],
  "Ashok Leyland": ["Falcon", "Oyster", "Partner", "Dost", "AVTR"]
};
var CAR_MAKES = Object.keys(CAR_CATALOG).sort((a, b) => a.localeCompare(b, "en"));
var key = (s) => s.toLowerCase().replace(/[\s\-_.]/g, "");
var index = (list) => {
  const out = /* @__PURE__ */ new Map();
  for (const x of list) if (!out.has(key(x))) out.set(key(x), x);
  return out;
};
var makeIndex;
function canonicalMake(input) {
  const k = key(input);
  if (!k) return "";
  makeIndex ??= index(CAR_MAKES);
  return makeIndex.get(k) ?? input.trim();
}
function modelsFor(make) {
  const m = canonicalMake(make);
  return CAR_CATALOG[m] ?? [];
}

// src/domain/stockCarIndex.ts
var STOCK_CAR_FILES = {
  "Toyota|Land Cruiser": "toyota-land-cruiser",
  "Toyota|Land Cruiser Prado": "toyota-land-cruiser-prado",
  "Toyota|Land Cruiser 70": "toyota-land-cruiser-70",
  "Toyota|Camry": "toyota-camry",
  "Toyota|Corolla": "toyota-corolla",
  "Toyota|Corolla Cross": "toyota-corolla-cross",
  "Toyota|Yaris": "toyota-yaris",
  "Toyota|Yaris Cross": "toyota-yaris-cross",
  "Toyota|RAV4": "toyota-rav4",
  "Toyota|Fortuner": "toyota-fortuner",
  "Toyota|Hilux": "toyota-hilux",
  "Toyota|Hiace": "toyota-hiace",
  "Toyota|Coaster": "toyota-coaster",
  "Toyota|Avalon": "toyota-avalon",
  "Toyota|Rush": "toyota-rush",
  "Toyota|Raize": "toyota-raize",
  "Toyota|Innova": "toyota-innova",
  "Toyota|Sequoia": "toyota-sequoia",
  "Toyota|Tundra": "toyota-tundra",
  "Toyota|Tacoma": "toyota-tacoma",
  "Toyota|4Runner": "toyota-4runner",
  "Toyota|FJ Cruiser": "toyota-fj-cruiser",
  "Toyota|Highlander": "toyota-highlander",
  "Toyota|Granvia": "toyota-granvia",
  "Toyota|C-HR": "toyota-c-hr",
  "Toyota|Crown": "toyota-crown",
  "Toyota|Supra": "toyota-supra",
  "Toyota|GR86": "toyota-gr86",
  "Toyota|86": "toyota-gr86",
  "Toyota|Previa": "toyota-previa",
  "Toyota|Sienna": "toyota-sienna",
  "Toyota|Avanza": "toyota-avanza",
  "Toyota|Veloz": "toyota-avanza",
  "Toyota|Urban Cruiser": "toyota-urban-cruiser",
  "Toyota|bZ4X": "toyota-bz4x",
  "Toyota|Echo": "toyota-echo",
  "Nissan|Patrol": "nissan-patrol",
  "Nissan|Patrol Safari": "nissan-patrol",
  "Nissan|Patrol Pickup": "nissan-patrol",
  "Nissan|Sunny": "nissan-sunny",
  "Nissan|Altima": "nissan-altima",
  "Nissan|Maxima": "nissan-maxima",
  "Nissan|Sentra": "nissan-sentra",
  "Nissan|Kicks": "nissan-kicks",
  "Nissan|X-Trail": "nissan-x-trail",
  "Nissan|Pathfinder": "nissan-pathfinder",
  "Nissan|Armada": "nissan-armada",
  "Nissan|Navara": "nissan-navara",
  "Nissan|Juke": "nissan-juke",
  "Nissan|Qashqai": "nissan-qashqai",
  "Nissan|Magnite": "nissan-magnite",
  "Nissan|Tiida": "nissan-tiida",
  "Nissan|Micra": "nissan-micra",
  "Nissan|Murano": "nissan-murano",
  "Nissan|Xterra": "nissan-xterra",
  "Nissan|Urvan": "nissan-urvan",
  "Nissan|370Z": "nissan-370z",
  "Nissan|Z": "nissan-z",
  "Nissan|GT-R": "nissan-gt-r",
  "Lexus|LX": "lexus-lx",
  "Lexus|LX 570": "lexus-lx",
  "Lexus|LX 600": "lexus-lx",
  "Lexus|GX": "lexus-gx",
  "Lexus|GX 460": "lexus-gx",
  "Lexus|GX 550": "lexus-gx",
  "Lexus|RX": "lexus-rx",
  "Lexus|RX 350": "lexus-rx",
  "Lexus|RX 500h": "lexus-rx",
  "Lexus|NX": "lexus-nx",
  "Lexus|NX 350": "lexus-nx",
  "Lexus|UX": "lexus-ux",
  "Lexus|ES": "lexus-es",
  "Lexus|ES 250": "lexus-es",
  "Lexus|ES 350": "lexus-es",
  "Lexus|IS": "lexus-is",
  "Lexus|IS 300": "lexus-is",
  "Lexus|LS": "lexus-ls",
  "Lexus|LS 500": "lexus-ls",
  "Lexus|GS": "lexus-gs",
  "Lexus|RC": "lexus-rc",
  "Lexus|LC": "lexus-lc",
  "Lexus|LM": "lexus-lm",
  "Lexus|TX": "lexus-tx",
  "Lexus|LBX": "lexus-lbx",
  "Mitsubishi|Pajero": "mitsubishi-pajero",
  "Mitsubishi|Pajero Sport": "mitsubishi-pajero-sport",
  "Mitsubishi|Montero": "mitsubishi-pajero",
  "Mitsubishi|L200": "mitsubishi-l200",
  "Mitsubishi|Triton": "mitsubishi-l200",
  "Mitsubishi|Lancer": "mitsubishi-lancer",
  "Mitsubishi|Lancer EX": "mitsubishi-lancer",
  "Mitsubishi|Attrage": "mitsubishi-attrage",
  "Mitsubishi|Mirage": "mitsubishi-attrage",
  "Mitsubishi|ASX": "mitsubishi-asx",
  "Mitsubishi|Outlander": "mitsubishi-outlander",
  "Mitsubishi|Eclipse Cross": "mitsubishi-eclipse-cross",
  "Mitsubishi|Xpander": "mitsubishi-xpander",
  "Mitsubishi|Galant": "mitsubishi-galant",
  "Mitsubishi|Canter": "mitsubishi-canter",
  "Hyundai|Accent": "hyundai-accent",
  "Hyundai|Elantra": "hyundai-elantra",
  "Hyundai|Sonata": "hyundai-sonata",
  "Hyundai|Azera": "hyundai-azera",
  "Hyundai|Grandeur": "hyundai-azera",
  "Hyundai|Tucson": "hyundai-tucson",
  "Hyundai|Santa Fe": "hyundai-santa-fe",
  "Hyundai|Creta": "hyundai-creta",
  "Hyundai|Kona": "hyundai-kona",
  "Hyundai|Venue": "hyundai-venue",
  "Hyundai|Palisade": "hyundai-palisade",
  "Hyundai|i10": "hyundai-i10",
  "Hyundai|Grand i10": "hyundai-i10",
  "Hyundai|i20": "hyundai-i20",
  "Hyundai|i30": "hyundai-i30",
  "Hyundai|Veloster": "hyundai-veloster",
  "Hyundai|H-1": "hyundai-h-1",
  "Hyundai|Staria": "hyundai-staria",
  "Hyundai|Ioniq 5": "hyundai-ioniq-5",
  "Hyundai|Ioniq 6": "hyundai-ioniq-6",
  "Kia|Picanto": "kia-picanto",
  "Kia|Pegas": "kia-pegas",
  "Kia|Rio": "kia-rio",
  "Kia|Cerato": "kia-cerato",
  "Kia|K5": "kia-k5",
  "Kia|Optima": "kia-k5",
  "Kia|Cadenza": "kia-cadenza",
  "Kia|K8": "kia-k8",
  "Kia|Soul": "kia-soul",
  "Kia|Seltos": "kia-seltos",
  "Kia|Sonet": "kia-sonet",
  "Kia|Sportage": "kia-sportage",
  "Kia|Sorento": "kia-sorento",
  "Kia|Telluride": "kia-telluride",
  "Kia|Carnival": "kia-carnival",
  "Kia|Carens": "kia-carens",
  "Kia|Mohave": "kia-mohave",
  "Kia|EV6": "kia-ev6",
  "Kia|EV9": "kia-ev9",
  "Honda|Civic": "honda-civic",
  "Honda|Accord": "honda-accord",
  "Honda|City": "honda-city",
  "Honda|Jazz": "honda-jazz",
  "Honda|HR-V": "honda-hr-v",
  "Honda|CR-V": "honda-cr-v",
  "Honda|ZR-V": "honda-zr-v",
  "Honda|Pilot": "honda-pilot",
  "Honda|Passport": "honda-passport",
  "Honda|Odyssey": "honda-odyssey",
  "Mazda|Mazda2": "mazda-mazda2",
  "Mazda|Mazda3": "mazda-mazda3",
  "Mazda|Mazda6": "mazda-mazda6",
  "Mazda|CX-3": "mazda-cx-3",
  "Mazda|CX-30": "mazda-cx-30",
  "Mazda|CX-5": "mazda-cx-5",
  "Mazda|CX-60": "mazda-cx-60",
  "Mazda|CX-9": "mazda-cx-9",
  "Mazda|CX-90": "mazda-cx-90",
  "Mazda|MX-5": "mazda-mx-5",
  "Mazda|BT-50": "mazda-bt-50",
  "Ford|F-150": "ford-f-150",
  "Ford|F-150 Raptor": "ford-f-150",
  "Ford|F-250": "ford-f-250",
  "Ford|Ranger": "ford-ranger",
  "Ford|Ranger Raptor": "ford-ranger-raptor",
  "Ford|Explorer": "ford-explorer",
  "Ford|Expedition": "ford-expedition",
  "Ford|Edge": "ford-edge",
  "Ford|Escape": "ford-escape",
  "Ford|Territory": "ford-territory",
  "Ford|Everest": "ford-everest",
  "Ford|Bronco": "ford-bronco",
  "Ford|Mustang": "ford-mustang",
  "Ford|Taurus": "ford-taurus",
  "Ford|Fusion": "ford-fusion",
  "Ford|Focus": "ford-focus",
  "Ford|Fiesta": "ford-fiesta",
  "Ford|Figo": "ford-figo",
  "Ford|EcoSport": "ford-ecosport",
  "Ford|Transit": "ford-transit",
  "Chevrolet|Tahoe": "chevrolet-tahoe",
  "Chevrolet|Suburban": "chevrolet-suburban",
  "Chevrolet|Silverado": "chevrolet-silverado",
  "Chevrolet|Colorado": "chevrolet-colorado",
  "Chevrolet|Traverse": "chevrolet-traverse",
  "Chevrolet|Blazer": "chevrolet-blazer",
  "Chevrolet|Equinox": "chevrolet-equinox",
  "Chevrolet|Captiva": "chevrolet-captiva",
  "Chevrolet|Trailblazer": "chevrolet-trailblazer",
  "Chevrolet|Groove": "chevrolet-groove",
  "Chevrolet|Spark": "chevrolet-spark",
  "Chevrolet|Aveo": "chevrolet-aveo",
  "Chevrolet|Cruze": "chevrolet-cruze",
  "Chevrolet|Malibu": "chevrolet-malibu",
  "Chevrolet|Impala": "chevrolet-impala",
  "Chevrolet|Caprice": "chevrolet-caprice",
  "Chevrolet|Lumina": "chevrolet-lumina",
  "Chevrolet|Camaro": "chevrolet-camaro",
  "Chevrolet|Corvette": "chevrolet-corvette",
  "Chevrolet|Express": "chevrolet-express",
  "GMC|Yukon": "chevrolet-tahoe",
  "GMC|Yukon XL": "chevrolet-tahoe",
  "GMC|Sierra": "chevrolet-silverado",
  "GMC|Canyon": "chevrolet-colorado",
  "GMC|Acadia": "gmc-acadia",
  "GMC|Terrain": "gmc-terrain",
  "GMC|Savana": "chevrolet-express",
  "GMC|Hummer EV": "gmc-hummer-ev",
  "Cadillac|Escalade": "cadillac-escalade",
  "Cadillac|XT4": "cadillac-xt4",
  "Cadillac|XT5": "cadillac-xt5",
  "Cadillac|XT6": "cadillac-xt6",
  "Cadillac|CT4": "cadillac-ct4",
  "Cadillac|CT5": "cadillac-ct5",
  "Cadillac|CTS": "cadillac-cts",
  "Cadillac|ATS": "cadillac-ats",
  "Cadillac|SRX": "cadillac-srx",
  "Cadillac|Lyriq": "cadillac-lyriq",
  "Dodge|Charger": "dodge-charger",
  "Dodge|Challenger": "dodge-challenger",
  "Dodge|Durango": "dodge-durango",
  "Dodge|Journey": "dodge-journey",
  "Dodge|Caliber": "dodge-caliber",
  "Dodge|Neon": "dodge-neon",
  "Dodge|Ram": "dodge-ram",
  "RAM|1500": "dodge-ram",
  "RAM|1500 TRX": "dodge-ram",
  "RAM|2500": "dodge-ram",
  "RAM|3500": "dodge-ram",
  "Jeep|Wrangler": "jeep-wrangler",
  "Jeep|Grand Cherokee": "jeep-grand-cherokee",
  "Jeep|Grand Cherokee L": "jeep-grand-cherokee",
  "Jeep|Cherokee": "jeep-cherokee",
  "Jeep|Compass": "jeep-compass",
  "Jeep|Renegade": "jeep-renegade",
  "Jeep|Gladiator": "jeep-gladiator",
  "Jeep|Wagoneer": "jeep-wagoneer",
  "Jeep|Grand Wagoneer": "jeep-wagoneer",
  "Chrysler|300": "chrysler-300",
  "Chrysler|300C": "chrysler-300",
  "Chrysler|Pacifica": "chrysler-pacifica",
  "Lincoln|Navigator": "lincoln-navigator",
  "Lincoln|Aviator": "lincoln-aviator",
  "Lincoln|Nautilus": "lincoln-nautilus",
  "Lincoln|Corsair": "lincoln-corsair",
  "Lincoln|MKZ": "lincoln-mkz",
  "Lincoln|MKX": "lincoln-mkx",
  "Hummer|H1": "hummer-h1",
  "Hummer|H2": "hummer-h2",
  "Hummer|H3": "hummer-h3",
  "Mercedes-Benz|A-Class": "mercedes-benz-a-class",
  "Mercedes-Benz|C-Class": "mercedes-benz-c-class",
  "Mercedes-Benz|E-Class": "mercedes-benz-e-class",
  "Mercedes-Benz|S-Class": "mercedes-benz-s-class",
  "Mercedes-Benz|CLA": "mercedes-benz-cla",
  "Mercedes-Benz|CLS": "mercedes-benz-cls",
  "Mercedes-Benz|GLA": "mercedes-benz-gla",
  "Mercedes-Benz|GLB": "mercedes-benz-glb",
  "Mercedes-Benz|GLC": "mercedes-benz-glc",
  "Mercedes-Benz|GLE": "mercedes-benz-gle",
  "Mercedes-Benz|GLS": "mercedes-benz-gls",
  "Mercedes-Benz|G-Class": "mercedes-benz-g-class",
  "Mercedes-Benz|G 63 AMG": "mercedes-benz-g-class",
  "Mercedes-Benz|AMG GT": "mercedes-benz-amg-gt",
  "Mercedes-Benz|SL": "mercedes-benz-sl",
  "Mercedes-Benz|V-Class": "mercedes-benz-v-class",
  "Mercedes-Benz|Vito": "mercedes-benz-v-class",
  "Mercedes-Benz|Sprinter": "mercedes-benz-sprinter",
  "Mercedes-Benz|Maybach S-Class": "mercedes-benz-maybach-s-class",
  "Mercedes-Benz|EQE": "mercedes-benz-eqe",
  "Mercedes-Benz|EQS": "mercedes-benz-eqs",
  "BMW|1 Series": "bmw-1-series",
  "BMW|2 Series": "bmw-2-series",
  "BMW|3 Series": "bmw-3-series",
  "BMW|4 Series": "bmw-4-series",
  "BMW|5 Series": "bmw-5-series",
  "BMW|7 Series": "bmw-7-series",
  "BMW|8 Series": "bmw-8-series",
  "BMW|X1": "bmw-x1",
  "BMW|X2": "bmw-x2",
  "BMW|X3": "bmw-x3",
  "BMW|X4": "bmw-x4",
  "BMW|X5": "bmw-x5",
  "BMW|X6": "bmw-x6",
  "BMW|X7": "bmw-x7",
  "BMW|XM": "bmw-xm",
  "BMW|Z4": "bmw-z4",
  "BMW|M3": "bmw-m3",
  "BMW|M4": "bmw-m4",
  "BMW|M5": "bmw-m5",
  "BMW|i4": "bmw-i4",
  "BMW|i7": "bmw-i7",
  "BMW|iX": "bmw-ix",
  "Audi|A3": "audi-a3",
  "Audi|A4": "audi-a4",
  "Audi|A5": "audi-a5",
  "Audi|A6": "audi-a6",
  "Audi|A7": "audi-a7",
  "Audi|A8": "audi-a8",
  "Audi|Q2": "audi-q2",
  "Audi|Q3": "audi-q3",
  "Audi|Q5": "audi-q5",
  "Audi|Q7": "audi-q7",
  "Audi|Q8": "audi-q8",
  "Audi|RS6": "audi-rs6",
  "Audi|RS Q8": "audi-q8",
  "Audi|TT": "audi-tt",
  "Audi|R8": "audi-r8",
  "Audi|e-tron": "audi-e-tron",
  "Audi|e-tron GT": "audi-e-tron-gt",
  "Volkswagen|Golf": "volkswagen-golf",
  "Volkswagen|Golf GTI": "volkswagen-golf",
  "Volkswagen|Jetta": "volkswagen-jetta",
  "Volkswagen|Passat": "volkswagen-passat",
  "Volkswagen|Polo": "volkswagen-polo",
  "Volkswagen|Tiguan": "volkswagen-tiguan",
  "Volkswagen|Touareg": "volkswagen-touareg",
  "Volkswagen|Teramont": "volkswagen-teramont",
  "Volkswagen|T-Roc": "volkswagen-t-roc",
  "Volkswagen|Arteon": "volkswagen-arteon",
  "Volkswagen|Amarok": "volkswagen-amarok",
  "Volkswagen|Transporter": "volkswagen-transporter",
  "Volkswagen|Beetle": "volkswagen-beetle",
  "Volkswagen|ID.4": "volkswagen-id-4",
  "Porsche|Cayenne": "porsche-cayenne",
  "Porsche|Cayenne Coupe": "porsche-cayenne",
  "Porsche|Macan": "porsche-macan",
  "Porsche|Panamera": "porsche-panamera",
  "Porsche|911": "porsche-911",
  "Porsche|Taycan": "porsche-taycan",
  "Porsche|Cayman": "porsche-cayman",
  "Porsche|Boxster": "porsche-cayman",
  "Porsche|718": "porsche-718",
  "Land Rover|Range Rover": "land-rover-range-rover",
  "Land Rover|Range Rover Sport": "land-rover-range-rover-sport",
  "Land Rover|Range Rover Velar": "land-rover-range-rover-velar",
  "Land Rover|Range Rover Evoque": "land-rover-range-rover-evoque",
  "Land Rover|Defender": "land-rover-defender",
  "Land Rover|Discovery": "land-rover-discovery",
  "Land Rover|Discovery Sport": "land-rover-discovery-sport",
  "Land Rover|LR4": "land-rover-discovery",
  "Jaguar|F-Pace": "jaguar-f-pace",
  "Jaguar|E-Pace": "jaguar-e-pace",
  "Jaguar|I-Pace": "jaguar-i-pace",
  "Jaguar|XF": "jaguar-xf",
  "Jaguar|XE": "jaguar-xe",
  "Jaguar|XJ": "jaguar-xj",
  "Jaguar|F-Type": "jaguar-f-type",
  "Mini|Cooper": "mini-cooper",
  "Mini|Cooper S": "mini-cooper",
  "Mini|Countryman": "mini-countryman",
  "Mini|Clubman": "mini-clubman",
  "Mini|Paceman": "mini-paceman",
  "Volvo|XC40": "volvo-xc40",
  "Volvo|XC60": "volvo-xc60",
  "Volvo|XC90": "volvo-xc90",
  "Volvo|S60": "volvo-s60",
  "Volvo|S90": "volvo-s90",
  "Volvo|V60": "volvo-v60",
  "Volvo|EX30": "volvo-ex30",
  "Peugeot|208": "peugeot-208",
  "Peugeot|301": "peugeot-301",
  "Peugeot|308": "peugeot-308",
  "Peugeot|408": "peugeot-408",
  "Peugeot|508": "peugeot-508",
  "Peugeot|2008": "peugeot-2008",
  "Peugeot|3008": "peugeot-3008",
  "Peugeot|5008": "peugeot-5008",
  "Peugeot|Partner": "peugeot-partner",
  "Peugeot|Expert": "peugeot-expert",
  "Peugeot|Boxer": "peugeot-boxer",
  "Peugeot|Landtrek": "peugeot-landtrek",
  "Renault|Duster": "renault-duster",
  "Renault|Symbol": "renault-symbol",
  "Renault|Logan": "renault-logan",
  "Renault|Megane": "renault-megane",
  "Renault|Koleos": "renault-koleos",
  "Renault|Captur": "renault-captur",
  "Renault|Talisman": "renault-talisman",
  "Renault|Kwid": "renault-kwid",
  "Renault|Dokker": "renault-dokker",
  "Renault|Master": "renault-master",
  "Citroen|C3": "citroen-c3",
  "Citroen|C4": "citroen-c4",
  "Citroen|C5": "citroen-c5",
  "Citroen|C5 Aircross": "citroen-c5-aircross",
  "Citroen|Berlingo": "peugeot-partner",
  "Citroen|Jumpy": "peugeot-expert",
  "Infiniti|QX80": "infiniti-qx80",
  "Infiniti|QX60": "infiniti-qx60",
  "Infiniti|QX56": "infiniti-qx80",
  "Infiniti|QX55": "infiniti-qx55",
  "Infiniti|QX50": "infiniti-qx55",
  "Infiniti|QX70": "infiniti-qx70",
  "Infiniti|FX35": "infiniti-qx70",
  "Infiniti|Q50": "infiniti-q50",
  "Infiniti|Q60": "infiniti-q60",
  "Infiniti|Q70": "infiniti-q70",
  "Acura|MDX": "acura-mdx",
  "Acura|RDX": "acura-rdx",
  "Acura|TLX": "acura-tlx",
  "Acura|ZDX": "acura-zdx",
  "Suzuki|Swift": "suzuki-swift",
  "Suzuki|Dzire": "suzuki-dzire",
  "Suzuki|Ciaz": "suzuki-ciaz",
  "Suzuki|Baleno": "suzuki-baleno",
  "Suzuki|Ertiga": "suzuki-ertiga",
  "Suzuki|Vitara": "suzuki-vitara",
  "Suzuki|Grand Vitara": "suzuki-vitara",
  "Suzuki|Jimny": "suzuki-jimny",
  "Suzuki|Fronx": "suzuki-fronx",
  "Suzuki|Celerio": "suzuki-celerio",
  "Suzuki|Alto": "suzuki-alto",
  "Suzuki|S-Presso": "suzuki-s-presso",
  "Suzuki|APV": "suzuki-apv",
  "Subaru|Forester": "subaru-forester",
  "Subaru|Outback": "subaru-outback",
  "Subaru|XV": "subaru-xv",
  "Subaru|Crosstrek": "subaru-xv",
  "Subaru|Impreza": "subaru-impreza",
  "Subaru|Legacy": "subaru-legacy",
  "Subaru|WRX": "subaru-wrx",
  "Subaru|BRZ": "toyota-gr86",
  "Subaru|Ascent": "subaru-ascent",
  "Isuzu|D-Max": "isuzu-d-max",
  "Isuzu|MU-X": "isuzu-mu-x",
  "Isuzu|NPR": "isuzu-npr",
  "Isuzu|NQR": "isuzu-npr",
  "Isuzu|ELF": "isuzu-npr",
  "MG|MG3": "mg-mg3",
  "MG|MG4": "mg-mg4",
  "MG|MG5": "mg-mg5",
  "MG|MG6": "mg-mg6",
  "MG|MG7": "mg-mg7",
  "MG|ZS": "mg-zs",
  "MG|ZS EV": "mg-zs-ev",
  "MG|HS": "mg-hs",
  "MG|RX5": "mg-rx5",
  "MG|RX8": "mg-rx8",
  "MG|GT": "mg-gt",
  "MG|One": "mg-one",
  "MG|Whale": "mg-whale",
  "Geely|Coolray": "geely-coolray",
  "Geely|Emgrand": "geely-emgrand",
  "Geely|Tugella": "geely-tugella",
  "Geely|Monjaro": "geely-monjaro",
  "Geely|Okavango": "geely-okavango",
  "Geely|Azkarra": "geely-azkarra",
  "Geely|Starray": "geely-monjaro",
  "Geely|Preface": "geely-preface",
  "Geely|Geometry C": "geely-geometry-c",
  "Chery|Tiggo 2": "chery-tiggo-2",
  "Chery|Tiggo 4": "chery-tiggo-4",
  "Chery|Tiggo 4 Pro": "chery-tiggo-4",
  "Chery|Tiggo 7": "chery-tiggo-7",
  "Chery|Tiggo 7 Pro": "chery-tiggo-7",
  "Chery|Tiggo 8": "chery-tiggo-8",
  "Chery|Tiggo 8 Pro": "chery-tiggo-8",
  "Chery|Arrizo 5": "chery-arrizo-5",
  "Chery|Arrizo 6": "chery-arrizo-6",
  "Chery|Arrizo 8": "chery-arrizo-8",
  "Omoda|C5": "omoda-c5",
  "Omoda|E5": "omoda-c5",
  "Jaecoo|J7": "jaecoo-j7",
  "Jaecoo|J8": "jaecoo-j8",
  "Haval|H6": "haval-h6",
  "Haval|H6 GT": "haval-h6",
  "Haval|Jolion": "haval-jolion",
  "Haval|Dargo": "haval-dargo",
  "Haval|H9": "haval-h9",
  "Haval|H2": "haval-h2",
  "GWM|Wingle": "gwm-wingle",
  "GWM|Poer": "gwm-poer",
  "GWM|Cannon": "gwm-cannon",
  "Tank|300": "tank-300",
  "Tank|500": "tank-500",
  "Changan|Alsvin": "changan-alsvin",
  "Changan|Eado": "changan-eado",
  "Changan|CS35": "changan-cs35",
  "Changan|CS35 Plus": "changan-cs35",
  "Changan|CS55": "changan-cs55",
  "Changan|CS75": "changan-cs75",
  "Changan|CS85": "changan-cs85",
  "Changan|CS95": "changan-cs95",
  "Changan|UNI-K": "changan-uni-k",
  "Changan|UNI-T": "changan-uni-t",
  "Changan|UNI-V": "changan-uni-v",
  "Changan|Hunter": "changan-hunter",
  "JAC|J7": "jac-j7",
  "JAC|JS3": "jac-js3",
  "JAC|JS4": "jac-js4",
  "JAC|JS6": "jac-js6",
  "JAC|S3": "jac-s3",
  "JAC|T8": "jac-t8",
  "Jetour|X70": "jetour-x70",
  "Jetour|X70 Plus": "jetour-x70",
  "Jetour|X90": "jetour-x90",
  "Jetour|Dashing": "jetour-dashing",
  "Jetour|T1": "jetour-t1",
  "Jetour|T2": "jetour-t2",
  "Exeed|LX": "exeed-lx",
  "Exeed|TXL": "exeed-txl",
  "Exeed|VX": "exeed-vx",
  "Exeed|RX": "exeed-rx",
  "Hongqi|H5": "hongqi-h5",
  "Hongqi|H9": "hongqi-h9",
  "Hongqi|HS5": "hongqi-hs5",
  "Hongqi|HS7": "hongqi-hs7",
  "Hongqi|E-HS9": "hongqi-e-hs9",
  "GAC|GS3": "gac-gs3",
  "GAC|GS4": "gac-gs4",
  "GAC|GS8": "gac-gs8",
  "GAC|GA4": "gac-ga4",
  "GAC|GA6": "gac-ga6",
  "GAC|GA8": "gac-ga8",
  "GAC|Emkoo": "gac-emkoo",
  "GAC|Empow": "gac-empow",
  "GAC|M8": "gac-m8",
  "BAIC|X35": "baic-x35",
  "BAIC|X55": "baic-x55",
  "BAIC|X7": "baic-x7",
  "BAIC|BJ40": "baic-bj40",
  "BAIC|BJ60": "baic-bj60",
  "Bestune|T77": "bestune-t77",
  "Bestune|T99": "bestune-t99",
  "Bestune|B70": "bestune-b70",
  "BYD|Atto 3": "byd-atto-3",
  "BYD|Seal": "byd-seal",
  "BYD|Han": "byd-han",
  "BYD|Tang": "byd-tang",
  "BYD|Song Plus": "byd-song-plus",
  "BYD|Dolphin": "byd-dolphin",
  "BYD|Qin Plus": "byd-qin-plus",
  "BYD|Shark": "byd-shark",
  "Zeekr|001": "zeekr-001",
  "Zeekr|007": "zeekr-007",
  "Zeekr|X": "zeekr-x",
  "Lynk & Co|01": "lynk-and-co-01",
  "Lynk & Co|03": "lynk-and-co-03",
  "Lynk & Co|05": "lynk-and-co-05",
  "Lynk & Co|09": "lynk-and-co-09",
  "Tesla|Model 3": "tesla-model-3",
  "Tesla|Model Y": "tesla-model-y",
  "Tesla|Model S": "tesla-model-s",
  "Tesla|Model X": "tesla-model-x",
  "Tesla|Cybertruck": "tesla-cybertruck",
  "Polestar|2": "polestar-2",
  "Polestar|3": "polestar-3",
  "Polestar|4": "polestar-4",
  "Genesis|G70": "genesis-g70",
  "Genesis|G80": "genesis-g80",
  "Genesis|G90": "genesis-g90",
  "Genesis|GV60": "genesis-gv60",
  "Genesis|GV70": "genesis-gv70",
  "Genesis|GV80": "genesis-gv80",
  "Bentley|Bentayga": "bentley-bentayga",
  "Bentley|Continental GT": "bentley-continental-gt",
  "Bentley|Flying Spur": "bentley-flying-spur",
  "Bentley|Mulsanne": "bentley-mulsanne",
  "Rolls-Royce|Cullinan": "rolls-royce-cullinan",
  "Rolls-Royce|Ghost": "rolls-royce-ghost",
  "Rolls-Royce|Phantom": "rolls-royce-phantom",
  "Rolls-Royce|Wraith": "rolls-royce-wraith",
  "Rolls-Royce|Dawn": "rolls-royce-dawn",
  "Rolls-Royce|Spectre": "rolls-royce-spectre",
  "Lamborghini|Urus": "lamborghini-urus",
  "Lamborghini|Huracan": "lamborghini-huracan",
  "Lamborghini|Aventador": "lamborghini-aventador",
  "Lamborghini|Revuelto": "lamborghini-revuelto",
  "Ferrari|Roma": "ferrari-roma",
  "Ferrari|Portofino": "ferrari-portofino",
  "Ferrari|Purosangue": "ferrari-purosangue",
  "Ferrari|296 GTB": "ferrari-296-gtb",
  "Ferrari|F8 Tributo": "ferrari-f8-tributo",
  "Ferrari|SF90": "ferrari-sf90",
  "Ferrari|812": "ferrari-812",
  "Ferrari|488": "ferrari-488",
  "Maserati|Levante": "maserati-levante",
  "Maserati|Ghibli": "maserati-ghibli",
  "Maserati|Quattroporte": "maserati-quattroporte",
  "Maserati|Grecale": "maserati-grecale",
  "Maserati|MC20": "maserati-mc20",
  "Aston Martin|DBX": "aston-martin-dbx",
  "Aston Martin|DB11": "aston-martin-db11",
  "Aston Martin|DB12": "aston-martin-db12",
  "Aston Martin|Vantage": "aston-martin-vantage",
  "Aston Martin|DBS": "aston-martin-dbs",
  "McLaren|720S": "mclaren-720s",
  "McLaren|750S": "mclaren-720s",
  "McLaren|Artura": "mclaren-artura",
  "McLaren|GT": "mclaren-gt",
  "McLaren|570S": "mclaren-570s",
  "Alfa Romeo|Giulia": "alfa-romeo-giulia",
  "Alfa Romeo|Stelvio": "alfa-romeo-stelvio",
  "Alfa Romeo|Tonale": "alfa-romeo-tonale",
  "Fiat|500": "fiat-500",
  "Fiat|Tipo": "dodge-neon",
  "Fiat|Doblo": "fiat-doblo",
  "Fiat|Fiorino": "fiat-fiorino",
  "Fiat|Ducato": "peugeot-boxer",
  "Opel|Corsa": "opel-corsa",
  "Opel|Astra": "opel-astra",
  "Opel|Insignia": "opel-insignia",
  "Opel|Mokka": "opel-mokka",
  "Opel|Crossland": "opel-crossland",
  "Opel|Grandland": "opel-grandland",
  "Skoda|Octavia": "skoda-octavia",
  "Skoda|Superb": "skoda-superb",
  "Skoda|Kodiaq": "skoda-kodiaq",
  "Skoda|Karoq": "skoda-karoq",
  "Skoda|Kamiq": "skoda-kamiq",
  "Skoda|Rapid": "skoda-rapid",
  "Skoda|Fabia": "skoda-fabia",
  "Fuso|Canter": "mitsubishi-canter",
  "Fuso|Rosa": "fuso-rosa",
  "Hino|300": "hino-300",
  "Hino|500": "hino-500",
  "Ashok Leyland|Falcon": "ashok-leyland-falcon",
  "Ashok Leyland|Partner": "ashok-leyland-partner",
  "Ashok Leyland|Dost": "ashok-leyland-dost"
};

// src/domain/stockCars.ts
var MAKES = {
  benz: "Mercedes-Benz",
  mercedes: "Mercedes-Benz",
  merc: "Mercedes-Benz",
  mercedesbenz: "Mercedes-Benz",
  chevy: "Chevrolet",
  vw: "Volkswagen",
  infinity: "Infiniti",
  landrover: "Land Rover",
  greatwall: "GWM",
  mitsubishifuso: "Fuso",
  lynkco: "Lynk & Co",
  citroën: "Citroen"
};
var MODELS = {
  Toyota: { prado: "Land Cruiser Prado", lc: "Land Cruiser", fj: "FJ Cruiser" },
  Nissan: { safari: "Patrol Safari" }
};
var flat = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
var tokens = (s) => s.toLowerCase().match(new RegExp("\\p{L}+|\\p{N}+", "gu")) ?? [];
var known = /* @__PURE__ */ new Map();
function catalogueMake(make) {
  let m = known.get(make);
  if (m === void 0) {
    m = canonicalMake(make);
    if (!modelsFor(m).length) m = MAKES[flat(make)] ?? m;
    known.set(make, m);
  }
  return m;
}
function catalogueCar(make, model) {
  let m = catalogueMake(make);
  let typed = model.trim();
  const mk = flat(make);
  if (mk === "rangerover") [m, typed] = ["Land Rover", `Range Rover ${typed}`.trim()];
  const models = modelsFor(m);
  if (!models.length || !typed) return void 0;
  const words = tokens(typed);
  const starts = new Set(words.map((_, i) => words.slice(0, i + 1).join("")));
  let best;
  for (const x of models) {
    const k = flat(x);
    if (k && starts.has(k) && (!best || k.length > flat(best).length)) best = x;
  }
  if (best) return { make: m, model: best };
  const said = MODELS[m]?.[words[0] ?? ""];
  if (said) return { make: m, model: said };
  const badge = words[0] ?? "";
  if (m === "Mercedes-Benz" && /^[acegsv]$/.test(badge) && /^\d{2,3}$/.test(words[1] ?? "")) {
    const cls = `${badge.toUpperCase()}-Class`;
    if (models.includes(cls)) return { make: m, model: cls };
  }
  const num = m === "BMW" ? [words[0], words[0] === "m" ? words[1] : void 0].find((w) => /^[1-8]\d\d$/.test(w ?? "")) : void 0;
  if (num) {
    const series = `${num[0]} Series`;
    if (models.includes(series)) return { make: m, model: series };
  }
  return void 0;
}
function stockCarFile(make, model) {
  const car = catalogueCar(make, model);
  return car ? STOCK_CAR_FILES[`${car.make}|${car.model}`] : void 0;
}

// src/domain/visitPhotos.ts
var visitAt = (o) => o.arrivedAt ?? o.createdAt;
function photoOf(m, visits) {
  const own2 = m.visit ? visits.find((o2) => o2.id === m.visit) : void 0;
  const o = own2 ?? visits.filter((x) => visitAt(x) <= m.createdAt).sort((a, b) => visitAt(b).localeCompare(visitAt(a)) || b.createdAt.localeCompare(a.createdAt))[0];
  return { id: m.id, visit: o?.id, at: o ? visitAt(o) : m.createdAt, made: m.createdAt };
}
var photosByVisit = (photos, visits) => photos.map((m) => photoOf(m, visits)).sort((a, b) => a.at.localeCompare(b.at) || a.made.localeCompare(b.made));
function photoAt(list, o) {
  const at = visitAt(o);
  return (list.filter((p) => p.visit === o.id).pop() ?? list.filter((p) => p.at <= at).pop() ?? list.filter((p) => p === list[0] || !!p.visit && p.visit === list[0].visit).pop())?.id;
}

// src/owner/words.ts
var EN = {
  kind: {
    customer: "Customer payment",
    prepaid: "Prepayment",
    oldDebt: "Customer’s debt paid",
    other_in: "Other income",
    from_you: "Money from you",
    expense: "Expense",
    salary: "Salary",
    debt_paid: "Debt paid back",
    refund: "Refund to customer",
    to_you: "Cash handed to you",
    moveIn: "Cash from the bank",
    moveOut: "Cash put in the bank",
    fix: "Cash correction",
    credit_buy: "Bought on credit",
    count: "Cash counted"
  },
  pay: { salary: "Salary", advance: "Advance", bonus: "Bonus", deduction: "Deduction" },
  payFor: "{kind} for {month}",
  way: { cash: "Cash", card: "Card", transfer: "Bank transfer", cheque: "Cheque", youIn: "Paid to you", youOut: "Paid by you", credit: "On credit" },
  /** The same in a sum of several: «313.75 cash + 1,004.85 card». */
  by: { cash: "cash", card: "card", transfer: "bank transfer", cheque: "cheque", you: "by you", youIn: "to you", credit: "on credit" },
  count: { even: "Matched", short: "{sum} short", over: "{sum} over" },
  notPaid: "Not paid yet",
  owedTo: "owed to {who}",
  stillToPay: "{sum} still to pay",
  /** Written down after yesterday's evening, for days before today. */
  dayAlso: "For earlier days: {what}",
  forDay: "On {day}",
  corrected: "Corrected",
  was: "was {what}",
  cancelled: "Cancelled",
  many: "{n} operations",
  in: "Came in",
  out: "Went out",
  cashNow: "Cash in the garage",
  today: "Today",
  yesterday: "Yesterday",
  more: "and {n} more",
  refunds: "Refunds to customers",
  other: "Other",
  helloTitle: "🔔 Notifications are on",
  helloBody: "You will see every operation here."
};
var RU = {
  kind: {
    customer: "Оплата клиента",
    prepaid: "Предоплата",
    oldDebt: "Клиент вернул долг",
    other_in: "Прочий приход",
    from_you: "Деньги от вас",
    expense: "Расход",
    salary: "Зарплата",
    debt_paid: "Погашен долг",
    refund: "Возврат клиенту",
    to_you: "Передано вам",
    moveIn: "Наличные из банка",
    moveOut: "Наличные отданы в банк",
    fix: "Поправка наличных",
    credit_buy: "Куплено в долг",
    count: "Наличные пересчитаны"
  },
  pay: { salary: "Зарплата", advance: "Аванс", bonus: "Премия", deduction: "Удержание" },
  payFor: "{kind} за {month}",
  way: { cash: "Наличные", card: "Карта", transfer: "Перевод", cheque: "Банковский чек", youIn: "Заплатили вам", youOut: "Заплатили вы", credit: "В долг" },
  by: { cash: "наличными", card: "картой", transfer: "переводом", cheque: "банковским чеком", you: "вами", youIn: "вам", credit: "в долг" },
  count: { even: "Сошлось", short: "Не хватило {sum}", over: "Лишних {sum}" },
  notPaid: "Ещё не оплачено",
  owedTo: "гараж должен: {who}",
  stillToPay: "осталось доплатить {sum}",
  dayAlso: "За прошлые дни: {what}",
  forDay: "{day}",
  corrected: "Исправлено",
  was: "раньше: {what}",
  cancelled: "Отменено",
  many: "Операций: {n}",
  in: "Пришло",
  out: "Ушло",
  cashNow: "Наличные в гараже",
  today: "Сегодня",
  yesterday: "Вчера",
  more: "и ещё {n}",
  refunds: "Возвраты клиентам",
  other: "Прочее",
  helloTitle: "🔔 Уведомления включены",
  helloBody: "Здесь будет каждая операция."
};
var DICT = { en: EN, ru: RU };
var wordsOf = (lang) => DICT[lang] ?? EN;
var fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));
function sum(fils) {
  const a = Math.abs(Math.round(fils));
  return `${Math.round(fils) < 0 ? "−" : ""}${String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${String(a % 100).padStart(2, "0")}`;
}
var LOCALE = { en: "en-GB", ru: "ru-RU" };
var fmts = /* @__PURE__ */ new Map();
var fmt = (lang, key2, o) => {
  const k = `${lang} ${key2}`;
  let f = fmts.get(k);
  if (!f) fmts.set(k, f = new Intl.DateTimeFormat(LOCALE[lang], { ...o, timeZone: "UTC" }));
  return f;
};
var noon = (d) => /* @__PURE__ */ new Date(`${d}T12:00:00Z`);
var cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
var dayText = (d, lang, today) => fmt(lang, d.slice(0, 4) === today.slice(0, 4) ? "dm" : "dmy", { day: "numeric", month: "long", ...d.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" } }).format(noon(d)).replace(/\s*г\.$/, "");
function dayHead(d, lang, today) {
  const w = wordsOf(lang);
  const diff = Math.round((noon(today).getTime() - noon(d).getTime()) / 864e5);
  if (diff === 0) return w.today;
  if (diff === 1) return w.yesterday;
  return cap(`${fmt(lang, "wd", { weekday: "long" }).format(noon(d))}, ${dayText(d, lang, today)}`);
}
var monthText = (m, lang) => cap(`${fmt(lang, "mon", { month: "long" }).format(noon(`${m}-15`))} ${m.slice(0, 4)}`);
var monthShort = (m, lang, today) => cap(m.slice(0, 4) === today.slice(0, 4) ? fmt(lang, "mon", { month: "long" }).format(noon(`${m}-15`)) : monthText(m, lang));
var SHORT = new Set("oil air fan cap rod arm hub rim tie top new old car key bar pad pin nut kit set for and the of to in on at by or no per all box gas jet jaw cut fix fit wax rag mat van bus tyre tire end rear left side seal both low high mid out off up down work item hand hose pump belt bulb lamp door lock wash tea gum tap bag ink pen".split(" "));
function calm(raw) {
  const text = raw.replace(/\s*\(\s*\)/g, "");
  if (!text || new RegExp("\\p{Ll}", "u").test(text)) return text.replace(new RegExp("^\\s*\\p{Ll}", "u"), (c) => c.toUpperCase());
  const out = text.replace(/[\p{L}\p{N}][\p{L}\p{N}’'-]*/gu, (w) => {
    if (/\d/.test(w)) return w;
    const low2 = w.toLowerCase();
    if (w.length <= 3 && !SHORT.has(low2)) return w;
    if (w.includes("-") && w.split("-").some((p) => p.length <= 2)) return w;
    return low2;
  });
  return out.replace(new RegExp("\\p{L}", "u"), (c) => c.toUpperCase());
}
var MARK = /^(l\.?l\.?[cp]?\.?|fz|fze|fzc|fzco|fz-llc|uae|u\.a\.e\.?|co|gmc|bmw|ac|cctv)$/i;
var SMALL = /* @__PURE__ */ new Set(["and", "of", "for", "the"]);
function calmName(text) {
  const loud = !new RegExp("\\p{Ll}", "u").test(text);
  return text.trim().split(/(\s+)/).map((w, i) => {
    const bare = w.replace(/[.,]+$/, "");
    if (!loud && !/^(MR|MRS|MS|MISS|DR)$/.test(bare)) return i ? w : w.replace(new RegExp("^\\p{Ll}", "u"), (c) => c.toUpperCase());
    if (/\d/.test(w) || !new RegExp("\\p{L}", "u").test(w)) return w;
    if (/^co$/i.test(bare)) return `Co${w.slice(2)}`;
    if (MARK.test(bare) || /^[A-Z]{2,4}$/.test(bare) && !/[AEIOUY]/.test(bare) && !/^(MR|MRS|MS|DR|ST)$/.test(bare)) return w;
    const low2 = w.toLowerCase();
    if (i && SMALL.has(low2)) return low2;
    return low2.replace(new RegExp("(^|[-(&/.])(\\p{L})", "gu"), (_, a, c) => a + c.toUpperCase());
  }).join("");
}
var catName = (o, cats, lang) => o.cat ? cats[o.cat]?.[lang] : void 0;
function kindWord(o, lang) {
  const w = wordsOf(lang);
  if (o.kind === "customer") return o.pre ? w.kind.prepaid : o.paid ? w.kind.oldDebt : w.kind.customer;
  if (o.kind === "move") return o.dir === "in" ? w.kind.moveIn : w.kind.moveOut;
  if (o.kind === "salary" && o.pay) {
    const kind = w.pay[o.pay.kind] ?? w.kind.salary;
    return o.pay.month && o.pay.month !== o.d.slice(0, 7) ? fill(w.payFor, { kind, month: lang === "ru" ? monthShort(o.pay.month, lang, o.d).toLowerCase() : monthShort(o.pay.month, lang, o.d) }) : kind;
  }
  return w.kind[o.kind];
}
function wayWord(o, lang) {
  const w = wordsOf(lang).way;
  return o.way === "you" ? o.dir === "in" ? w.youIn : w.youOut : w[o.way];
}
var things = (o, lang) => {
  if (!o.lines?.length) return void 0;
  const [name, qty] = o.lines[0];
  return `${calm(name)}${qty !== 1 ? ` × ${qty}` : ""}${o.lines.length > 1 ? ` ${fill(wordsOf(lang).more, { n: o.lines.length - 1 })}` : ""}`;
};
var isNumber = (s) => /^#?[\w/-]*\d[\w/-]*$/.test(s) && !/\s/.test(s);
function titleOf(o, cats, lang) {
  switch (o.kind) {
    case "customer":
      return o.who || o.job?.who || o.job?.car || (o.note && !isNumber(o.note) ? calm(o.note) : void 0) || kindWord(o, lang);
    case "refund":
      return o.who || o.job?.who || o.job?.car || kindWord(o, lang);
    case "expense":
    case "credit_buy":
      return things(o, lang) || (o.note && !isNumber(o.note) ? calm(o.note) : void 0) || catName(o, cats, lang) || o.who || kindWord(o, lang);
    case "salary":
      return o.who || kindWord(o, lang);
    case "debt_paid":
      return o.who || kindWord(o, lang);
    case "other_in":
      return (o.note && !isNumber(o.note) ? calm(o.note) : void 0) || catName(o, cats, lang) || kindWord(o, lang);
    default:
      return kindWord(o, lang);
  }
}
var wayWas = (o, lang) => lang === "ru" ? wayWord(o, lang).toLowerCase() : wayWord(o, lang);
function countWord(c, lang) {
  const w = wordsOf(lang).count;
  return c.diff === 0 ? w.even : fill(c.diff < 0 ? w.short : w.over, { sum: sum(Math.abs(c.diff)) });
}

// src/owner/feed.ts
var OWNER_TABLES = [
  "settings",
  "payments",
  "incomes",
  "expenses",
  "cashMovements",
  "cashClosings",
  "creditPayments",
  "salaryPayments",
  "orders",
  "invoices",
  "items",
  "debts",
  "historyInvoices",
  "customers",
  "vehicles",
  "employees",
  "suppliers",
  "lenders",
  "expenseCategories",
  "incomeCategories",
  "moneyTags",
  "media"
];
var PAPER_SLOTS = /* @__PURE__ */ new Set(["receipt", "proof", "signature"]);
var LEFT = /* @__PURE__ */ new Set(["delivered", "closed", "cancelled"]);
var isPaperSlot = (slot) => PAPER_SLOTS.has(slot);
var isOwnerSlot = (slot) => slot === "cover" || PAPER_SLOTS.has(slot);
function groupBy(list, key2) {
  const by = /* @__PURE__ */ new Map();
  for (const x of list) {
    const k = key2(x);
    if (!k) continue;
    const had = by.get(k);
    if (had) had.push(x);
    else by.set(k, [x]);
  }
  return by;
}
function hashOf(text) {
  let a = 2166136261;
  let b = 2654435769;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b ^ c, 2246822507);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}
var WAY = { cash: "cash", card: "card", transfer: "transfer", cheque: "cheque", outside: "you", credit: "credit" };
function wayOf(o) {
  if (o.source === "owner_took") return "you";
  return WAY[o.entry?.method ?? "cash"] ?? "cash";
}
var nameOf = (s) => s ? calmName(s) : void 0;
function kindOf(o) {
  const e = o.entry;
  if (o.count) return "count";
  switch (o.type) {
    case "customer_payment":
    case "customer_deposit":
      return "customer";
    case "customer_refund":
      return "refund";
    case "owner_cash_advance":
    case "owner_bank_advance":
      return "from_you";
    case "cash_returned_to_owner":
      return "to_you";
    case "internal_transfer":
      return "move";
    case "cash_adjustment":
      return "fix";
    case "credit_purchase":
      return "credit_buy";
    case "credit_repayment":
      return "debt_paid";
    // The owner took it himself: a customer's money past the cash box — or, by its category, another income.
    case "owner_direct_collection":
      return e?.source === "income" && !["debt", "service", "sales"].includes(e.category) ? "other_in" : "customer";
    // He paid it himself: a refund, a debt of the garage, a salary, an expense — the way says that he did.
    case "owner_direct_payment":
      if (e?.category === "refund") return "refund";
      if (e?.source === "credit" || o.categoryCode === "debts") return "debt_paid";
      return e?.salary ? "salary" : "expense";
    case "operating_expense":
      return e?.salary ? "salary" : "expense";
    default:
      return "other_in";
  }
}
function ownerFeed(r, now = (/* @__PURE__ */ new Date()).toISOString(), wasOf2) {
  const today = dubaiDate(now);
  const settings = r.settings ?? {};
  const opening = openingCash(r.cashClosings, settings.cashStartFils);
  const owed2 = owedIndex(r.suppliers, r.lenders);
  const book = buildLedger({
    cashStartFils: opening.fils,
    cardStartFils: settings.cardStartFils ?? 0,
    payments: r.payments,
    incomes: r.incomes,
    expenses: r.expenses,
    movements: r.cashMovements,
    closings: r.cashClosings,
    creditPayments: r.creditPayments,
    orders: r.orders,
    owed: owed2,
    salaries: r.salaryPayments
  });
  const recordedAt = recordedAtOf({ payments: r.payments, incomes: r.incomes, expenses: r.expenses, creditPayments: r.creditPayments, movements: r.cashMovements, closings: r.cashClosings });
  const owner = ownerSetupOf(settings, r.incomeCategories);
  const customers = new Map(r.customers.map((c) => [c.id, c]));
  const vehicles = new Map(r.vehicles.map((v) => [v.id, v]));
  const employees = new Map(r.employees.map((e) => [e.id, e]));
  const orders = new Map(r.orders.map((o) => [o.id, o]));
  const invoicesOf = groupBy(asGiven(r.invoices), (i) => i.orderId);
  const itemsOf = groupBy(r.items, (i) => i.orderId);
  const paymentsOf = groupBy(r.payments, (p) => p.orderId);
  const media = groupBy(
    r.media.filter((m) => isPaperSlot(m.slot)),
    (m) => m.ownerId
  );
  const ops = financeOps(
    book.entries,
    {
      owner: { names: owner.name ? [owner.name] : [], categories: owner.categories, confirmed: owner.confirmed },
      expenseCodes: new Map(r.expenseCategories.map((c) => [c.id, c.code])),
      tags: new Map(r.moneyTags.map((t) => [t.id, t])),
      recordedAt,
      receipts: /* @__PURE__ */ new Set(),
      customerName: (id) => customerTitle(customers.get(id)),
      employeeName: (id) => employees.get(id)?.name
    },
    ownerTookOf(r.orders)
  );
  const incomes = new Map(r.incomes.map((i) => [i.id, i]));
  const paymentById = new Map(r.payments.map((p) => [p.id, p]));
  const expenses = new Map(r.expenses.map((e) => [e.id, e]));
  const spread2 = groupBy(
    r.payments.filter((p) => p.incomeId),
    (p) => p.incomeId
  );
  const covers = groupBy(
    r.media.filter((m) => m.slot === "cover" && m.kind === "photo"),
    (m) => m.ownerId
  );
  const visitsOf = groupBy(r.orders, (o) => o.vehicleId);
  const photos = new Map([...covers].map(([id, list2]) => [id, photosByVisit(list2, visitsOf.get(id) ?? [])]));
  const carOf3 = (vehicleId) => {
    const v = vehicleId ? vehicles.get(vehicleId) : void 0;
    if (!v) return {};
    const car = [v.make, v.model].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    return { ...car ? { car } : {}, ...hasPlate(v.plate) ? { plate: formatPlate(v.plate, "en") } : {} };
  };
  const looksOf = (vehicleId, order) => {
    const v = vehicleId ? vehicles.get(vehicleId) : void 0;
    if (!v) return {};
    const list2 = photos.get(v.id);
    const pic = list2?.length ? order ? photoAt(list2, order) : list2[list2.length - 1].id : void 0;
    const model = stockCarFile(v.make, v.model);
    return { ...pic ? { pic } : {}, ...model ? { model } : {} };
  };
  const jobOf = (orderId, vehicleId) => {
    const o = orderId ? orders.get(orderId) : void 0;
    if (o) {
      const who = nameOf(customerTitle(customers.get(o.customerId)));
      return { n: o.number, ...carOf3(o.vehicleId), ...who ? { who } : {}, ...customers.has(o.customerId) ? { c: o.customerId } : {}, ...looksOf(o.vehicleId, o) };
    }
    const car = carOf3(vehicleId);
    return car.car || car.plate ? { n: 0, ...car, ...looksOf(vehicleId) } : void 0;
  };
  const dueOf = (o) => orderDue(o, itemsOf.get(o.id) ?? [], invoicesOf.get(o.id) ?? [], paymentsOf.get(o.id) ?? []);
  const cats = {};
  const cat = (key2, c) => {
    if (!c) return void 0;
    cats[key2] ??= { en: calm(c.nameEn || c.nameRu), ru: calm(c.nameRu || c.nameEn) };
    return key2;
  };
  const expenseCat = new Map(r.expenseCategories.map((c) => [c.id, c]));
  const incomeCat = new Map(r.incomeCategories.map((c) => [c.code, c]));
  const byMonth = {};
  const months = /* @__PURE__ */ new Map();
  for (const o of ops) {
    const e = o.entry;
    const kind = kindOf(o);
    const out = {
      k: o.key,
      d: o.date,
      ...o.time ? { t: o.time } : {},
      at: recordedAt.get(o.key) ?? orders.get(o.orderId ?? "")?.waived?.at ?? `${o.at}+04:00`,
      dir: kind === "count" || kind === "credit_buy" ? "none" : o.kind,
      kind,
      f: o.amountFils,
      way: wayOf(o)
    };
    const paper = e?.source === "expense" ? { note: e.expenseNote, lines: e.lines } : e?.source === "credit" ? { note: void 0, lines: void 0 } : { note: e ? noteBesides(e) : void 0, lines: void 0 };
    const shop = kind === "credit_buy" && e?.vendor ? nameOf(e.shop ?? o.counterparty) : void 0;
    const who = kind === "from_you" || kind === "to_you" || kind === "count" ? void 0 : kind === "credit_buy" ? shop : nameOf(o.counterparty);
    if (who) out.who = who;
    if (kind === "customer" || kind === "refund" || e?.source === "income") {
      const c = incomes.get(e?.source === "income" ? e.id : "")?.customerId ?? orders.get(o.orderId ?? "")?.customerId;
      if (c && customers.has(c)) out.c = c;
    }
    if (kind === "credit_buy" && o.counterparty && nameOf(o.counterparty) !== who) out.owe = nameOf(o.counterparty);
    if (e?.source === "credit") {
      const bought2 = expenses.get(e.credit?.expenseId ?? "");
      const p = bought2 ? paperOf(bought2) : void 0;
      const what2 = p?.lines.length ? p.lines.map((l) => l.qty !== 1 ? `${l.name} × ${l.qty}` : l.name).join(", ") : p?.note;
      if (what2) out.note = what2;
      else if (e.voucher) out.note = ["Voucher", e.note].filter(Boolean).join(" · ");
    } else if (kind !== "count" && paper.note && paper.note !== o.counterparty) out.note = paper.note;
    if (paper.lines?.length) out.lines = paper.lines.map((l) => l.unitFils ? [l.name, l.qty, l.unitFils] : [l.name, l.qty]);
    if (kind === "expense" || kind === "salary" || kind === "credit_buy" || kind === "debt_paid") out.cat = cat(o.categoryId ?? "", expenseCat.get(o.categoryId ?? ""));
    else if (kind === "other_in" && e?.source === "income") out.cat = cat(`in:${e.category}`, incomeCat.get(e.category));
    if (out.cat === void 0) delete out.cat;
    const job = jobOf(o.orderId, o.vehicleId);
    if (job) out.job = job;
    const papers = [...media.get(o.id) ?? []].sort((a, b) => Number(b.slot === "receipt") - Number(a.slot === "receipt") || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const pics = papers.filter((m2) => m2.slot !== "signature" && m2.kind === "photo").map((m2) => m2.id);
    if (pics.length) out.pics = pics;
    const sign = papers.find((m2) => m2.slot === "signature") ?? (e?.salary ? media.get(e.salary.paymentId)?.find((m2) => m2.slot === "signature") : void 0);
    if (sign) out.sign = sign.id;
    const his = e?.source === "payment" ? paymentById.get(e.id) : e?.source === "income" ? incomes.get(e.id) : void 0;
    if (his?.byOwner && his.method === "outside") out.got = his.byOwner.way;
    if (o.holder === "cash_box" && e) out.after = e.cashAfter;
    if (kind === "credit_buy") out.left = e?.leftFils ?? o.amountFils;
    if (e?.splitId) out.split = e.splitId;
    if (e?.salary) out.pay = { kind: e.salary.kind, month: e.salary.month };
    if (o.type === "customer_deposit") out.pre = 1;
    if (e?.source === "income" && e.category === "debt") {
      const jobs = (spread2.get(e.id) ?? []).flatMap((p) => {
        const j = orders.get(p.orderId);
        return j ? [{ n: j.number, ...carOf3(j.vehicleId).car ? { car: carOf3(j.vehicleId).car } : {}, f: p.kind === "refund" ? -p.amountFils : p.amountFils }] : [];
      });
      const old = (incomes.get(e.id)?.historyParts ?? []).reduce((s, h) => s + h.amountFils, 0);
      if (jobs.length || old) out.paid = { jobs: jobs.sort((a, b) => a.n - b.n), ...old ? { old } : {} };
    }
    if (e?.source === "payment" && o.orderId) {
      const j = orders.get(o.orderId);
      const active = activeInvoice(invoicesOf.get(o.orderId) ?? []);
      if (j && active) out.inv = { total: active.totalFils, due: Math.max(0, dueOf(j)) };
    }
    if (o.count) out.count = { actual: o.count.actualFils, diff: o.count.diffFils, ...o.count.why ? { why: o.count.why } : {} };
    const was = wasOf2?.(out);
    if (was) out.was = was;
    const m = o.date.slice(0, 7);
    (byMonth[m] ??= []).push(out);
    const sum2 = months.get(m) ?? { n: 0, in: 0, out: 0 };
    sum2.n++;
    if (out.dir === "in") sum2.in += out.f;
    else if (out.dir === "out") sum2.out += out.f;
    months.set(m, sum2);
  }
  const flat2 = ops.filter((o) => o.holder === "cash_box");
  const lastCount = flat2.map((o, i) => ({ o, i })).filter((x) => x.o.count).pop();
  const count = lastCount ? {
    d: lastCount.o.date,
    ...lastCount.o.time ? { t: lastCount.o.time } : {},
    actual: lastCount.o.count.actualFils,
    diff: lastCount.o.count.diffFils,
    ...lastCount.o.count.why ? { why: lastCount.o.count.why } : {},
    later: flat2.length - 1 - lastCount.i
  } : void 0;
  const found = jobsOwing({ orders: r.orders, invoices: invoicesOf, payments: paymentsOf, items: itemsOf, debts: groupBy(r.debts, (d) => d.orderId) });
  const oldOf = groupBy(r.historyInvoices, (h) => h.customerId);
  const paidOld = groupBy(r.incomes, (i) => i.customerId);
  const history = [...oldOf].flatMap(([id, list2]) => {
    const c = customers.get(id);
    const dues = c ? historyDues(list2, paidOld.get(id) ?? []) : [];
    return c && dues.length ? [{ customer: c, dues }] : [];
  });
  const debtors = groupDebts(withPeople(found, customers, vehicles), history);
  const paidOff = groupBy(r.creditPayments, (p) => p.expenseId);
  const credits = r.expenses.filter((e) => e.method === "credit" && !e.voidedAt).map((expense) => ({ expense, leftFils: creditLeft(expense, paidOff.get(expense.id) ?? []) }));
  const { creditors, loose } = groupCredits(credits, r.suppliers, r.lenders);
  const bought = (c, to) => {
    const p = paperOf(c.expense);
    const what2 = p.lines.length ? p.lines.map((l) => l.qty !== 1 ? `${l.name} × ${l.qty}` : l.name).join(", ") : p.note;
    const shop = shopBeside(c.expense, to);
    return { k: opKey("expense", c.expense.id), d: c.expense.date, f: c.expense.amountFils, left: c.leftFils, ...what2 ? { what: what2 } : {}, ...shop ? { shop: nameOf(shop) } : {} };
  };
  const owedTo = [
    ...creditors.map((c) => ({ id: c.key, who: nameOf(c.name), f: c.leftFils, items: c.credits.map((x) => bought(x, c)) })),
    ...loose.length ? [{ id: "loose", f: loose.reduce((s, c) => s + c.leftFils, 0), items: loose.map((x) => bought(x)) }] : []
  ];
  const debtOf = new Map(debtors.flatMap((d) => d.cars.flatMap((c) => c.jobs.map((j) => [j.order.id, debtDueOf(j, d.customer)]))));
  const inv = {};
  for (const [orderId, all] of invoicesOf) {
    const o = orders.get(orderId);
    if (!o || o.imported?.history) continue;
    for (const i of invoicesShown(all)) {
      const c = customers.get(o.customerId);
      const off = i.status === "credited";
      const payments = paymentsOf.get(orderId) ?? [];
      const got = Math.max(0, paidNet(payments));
      const byOwner = o.waived?.via === "owner";
      const you = byOwner && got === 0;
      const paidAt = off ? void 0 : invoicePaidAt(i, all, payments, o);
      const due = off || byOwner ? 0 : Math.min(i.totalFils, Math.max(0, dueOf(o)));
      const paid = off ? 0 : byOwner ? i.totalFils : Math.min(i.totalFils, got);
      const lines2 = discountInTotals(i.lines).lines.map(({ line: l, gross }) => ({
        n: l.description,
        ...l.qty !== 1 ? { q: l.qty } : {},
        f: gross,
        ...l.kind === "part" ? {} : { w: 1 },
        ...l.detail ? { x: l.detail } : {},
        ...l.section ? { s: l.section } : {}
      }));
      const less = lines2.reduce((s, l) => s + l.f, 0) - i.totalFils;
      const who = nameOf(invoiceBuyer(i.buyer ?? { name: "" }, c).name || customerTitle(c));
      const by = debtOf.get(orderId);
      const d = dubaiDate(i.issuedAt);
      (inv[d.slice(0, 7)] ??= []).push({
        id: i.id,
        n: i.number,
        j: o.number,
        d,
        at: i.issuedAt,
        ...who ? { who } : {},
        ...c ? { c: c.id } : {},
        ...carOf3(o.vehicleId),
        ...looksOf(o.vehicleId, o),
        f: i.totalFils,
        vat: i.vatFils,
        paid,
        due,
        st: off ? "off" : due > 0 ? paid > 0 ? "part" : "open" : paid >= i.totalFils && i.totalFils > 0 ? "paid" : "free",
        ...due > 0 && by ? { by } : {},
        ...paidAt ? { on: dubaiDate(paidAt) } : {},
        ...you ? { you: 1 } : {},
        ...due > 0 && !LEFT.has(o.stage) ? { here: 1 } : {},
        lines: lines2,
        ...less > 0 ? { off: less } : {}
      });
    }
  }
  for (const l of Object.values(inv)) l.sort((a, b) => a.at.localeCompare(b.at) || a.j - b.j);
  const counted2 = (l) => l.filter((i) => i.st !== "off");
  const sumOf = (l, f) => l.reduce((s, i) => s + f(i), 0);
  const list = debtors.map((d) => debtorRow(d, today, carOf3)).sort((a, b) => (b.late ?? 0) - (a.late ?? 0) || b.f - a.f);
  const head = {
    v: 1,
    garage: calmName(settings.name ?? ""),
    owner: owner.decided ? owner.name : "",
    today,
    cash: { f: book.cash, ...count ? { count } : {} },
    months: [...months.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([m, s]) => ({ m, ...s, h: hashOf(JSON.stringify(byMonth[m])) })),
    cats,
    inv: Object.entries(inv).sort((a, b) => b[0].localeCompare(a[0])).map(([m, l]) => ({ m, n: counted2(l).length, f: sumOf(counted2(l), (i) => i.f), due: sumOf(l, (i) => i.due), h: hashOf(JSON.stringify(l)) })),
    can: { got: 1 },
    debts: { toUs: { f: list.reduce((s, d) => s + d.f, 0), list }, weOwe: { f: owedTo.reduce((s, c) => s + c.f, 0), list: owedTo } }
  };
  return { head, ops: byMonth, inv };
}
function invoicesShown(all) {
  const now = activeInvoice([...all]);
  if (now) return [now];
  const gone = all.filter((i) => i.type !== "credit_note" && i.status === "credited").sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  return gone.slice(0, 1);
}
var asGiven = (all) => all.map((i) => i.amending ? { ...i, amending: void 0 } : i);
function invoicePaper(r, id) {
  const all = asGiven(r.invoices);
  const invoice = all.find((i) => i.id === id);
  const order = invoice && r.orders.find((o) => o.id === invoice.orderId);
  const customer = order && r.customers.find((c) => c.id === order.customerId);
  const vehicle = order && r.vehicles.find((v) => v.id === order.vehicleId);
  if (!invoice || !order || !customer || !vehicle || !r.settings) return void 0;
  const invoices = all.filter((i) => i.orderId === order.id);
  const payments = r.payments.filter((p) => p.orderId === order.id).sort((x, y) => x.receivedAt.localeCompare(y.receivedAt));
  const original = invoice.originalInvoiceId ? r.invoices.find((i) => i.id === invoice.originalInvoiceId) : void 0;
  const rows = adviceRows(
    order,
    r.items.filter((i) => i.orderId === order.id)
  );
  return {
    view: invoicePageOf({ invoice, original, invoices, payments, customer, vehicle, settings: r.settings }, invoicePaidAt(invoice, invoices, payments, order)),
    ...rows.length ? { advice: { car: adviceCar(vehicle), job: order.number, rows } } : {},
    name: documentName(invoice.number, vehicle)
  };
}
function invoiceKept(r, id, pdfs) {
  const all = asGiven(r.invoices);
  const inv = all.find((i) => i.id === id);
  const order = inv && r.orders.find((o) => o.id === inv.orderId);
  if (!inv || !order) return void 0;
  const invoices = all.filter((i) => i.orderId === order.id);
  const payments = r.payments.filter((p) => p.orderId === order.id);
  const customer = r.customers.find((c) => c.id === order.customerId);
  return givenAsIssued(inv, invoices, payments, order, customer) ? pdfs.find((m) => keptPdfHolds(inv, m))?.id : void 0;
}
function debtorRow(d, today, carOf3) {
  const late = debtorLateDays(d, today);
  const jobRow = (j) => ({ n: j.order.number, ...carOf3(j.vehicle.id), d: dubaiDate(j.since), f: j.dueFils });
  const old = (h) => ({ ...h.plate ? { plate: h.plate } : {}, d: h.date, f: h.dueFils });
  const account = billingOf(d.customer) === "month";
  const months = d.months.map((m) => ({ m: m.month, due: accountDue(m.month, payDayOf(d.customer)), f: m.dueFils, jobs: [...m.history.map(old), ...m.jobs.map(jobRow)] }));
  const each = () => [
    ...d.months.filter((m) => m.history.length).map((m) => ({ m: m.month, f: m.history.reduce((s, h) => s + h.dueFils, 0), jobs: m.history.map(old) })),
    ...d.cars.flatMap((c) => c.jobs).sort((a, b) => a.since.localeCompare(b.since)).map((j) => {
      const due = debtDueOf(j, d.customer);
      return { ...due ? { due } : {}, f: j.dueFils, jobs: [jobRow(j)] };
    })
  ];
  const rows = account ? months : each();
  return { id: d.customer.id, who: nameOf(customerTitle(d.customer)) ?? "", f: d.totalFils, ...late ? { late } : {}, rows };
}
function boxNow(movements, closings, cashStartFils = 0) {
  const last = [...closings].sort((a, b) => a.closedAt.localeCompare(b.closedAt)).pop();
  return movements.filter((m) => !m.closingId).reduce((s, m) => s + (m.direction === "in" ? m.amountFils : -m.amountFils), last ? last.actualFils : cashStartFils);
}

// src/owner/sums.ts
var cameIn = (o) => o.dir === "in" && o.kind !== "from_you" && o.kind !== "move" && o.kind !== "fix";
var wentOut = (o) => o.dir === "out" && o.kind !== "to_you" && o.kind !== "move" && o.kind !== "fix";
var sideOf = (o) => o.kind === "credit_buy" ? "credit" : o.kind === "from_you" ? "fromYou" : o.kind === "to_you" ? "toYou" : cameIn(o) ? "in" : wentOut(o) ? "out" : "rest";
var total = (ops) => ops.reduce((s, o) => s + o.f, 0);
function parts2(ops, key2, name) {
  const by = /* @__PURE__ */ new Map();
  for (const o of ops) {
    const k = key2(o);
    const p = by.get(k) ?? { key: k, name: name(o), f: 0, ops: [] };
    p.f += o.f;
    p.ops.push(o);
    by.set(k, p);
  }
  return [...by.values()].sort((a, b) => b.f - a.f || a.name.localeCompare(b.name));
}
var WAY_ORDER = ["cash", "card", "transfer", "cheque", "you", "credit"];
var purposeOf = (o) => o.kind === "debt_paid" || o.kind === "refund" ? o.kind : o.cat ?? "";
var byWay = (ops, lang) => parts2(
  ops,
  (o) => o.way,
  (o) => o.way === "you" ? o.dir === "in" ? wordsOf(lang).way.youIn : wordsOf(lang).way.youOut : wordsOf(lang).way[o.way]
).sort((a, b) => WAY_ORDER.indexOf(a.key) - WAY_ORDER.indexOf(b.key));
function splitText(ops, lang) {
  const w = wordsOf(lang).by;
  const word = (p) => w[p.key === "you" && p.ops[0].dir === "in" ? "youIn" : p.key];
  const by = byWay(ops, lang);
  return by.length > 1 ? by.map((p) => `${sum(p.f)} ${word(p)}`).join(" + ") : by.map(word).join("");
}
var MONTHS = "january february march april may june july august september october november december января февраля марта апреля мая июня июля августа сентября октября ноября декабря".split(" ");

// src/owner/looks.ts
var BY_WORDS = [
  [/salar|\bwage|зарплат|аванс|bonus|преми/i, "person", "navy"],
  [/fuel|petrol|diesel|топлив|бензин|солярк/i, "pump", "sand"],
  [/\brent\b|аренд/i, "building", "teal"],
  [/\boil|lubric|consumab|масл|расходник/i, "oil", "sand"],
  // («Шины», «Автошины» — not «Мойка машин»; no lookbehind: Safari before 16.4 does not read it)
  [/\bpart|запчаст|детал|\bt[yi]re|(?:^|[^а]|[^м]а)шин/i, "part", "blue"],
  [/tool|equip|инструмент|оборудован/i, "wrench", "slate"],
  [/subcontract|outsourc|подрядч|на стороне/i, "handshake", "teal"],
  [/recovery|towing|transport|delivery|taxi|эвакуат|доставк|транспорт|такси/i, "truck", "sky"],
  [/utilit|electric|water|dewa|sewa|коммунал|электр|вода|свет/i, "bolt", "sky"],
  [/internet|phone|mobile|telecom|etisalat|\bdu\b|интернет|телефон|связь/i, "phone", "slate"],
  [/food|lunch|coffee|\bteas?\b|meal|еда|обед|кофе|чай|питан/i, "cup", "rose"],
  [/wash|clean|мойк|уборк/i, "drop", "sky"],
  [/insur|страхов/i, "shield", "navy"],
  [/visa|licen|govern|\brta\b|\bfine|\btax|passing|registr|виз|лиценз|штраф|налог|госус|пошлин|регистрац/i, "paper", "slate"],
  [/bank|fee|commission|банк|комисси/i, "bank", "slate"],
  [/\bmarketing|advert|реклам|маркетинг/i, "megaphone", "rose"],
  [/incident|damage|инцидент|ущерб/i, "alert", "rose"],
  [/office|station|print|офис|канцел/i, "paper", "slate"]
];
function lookOfPurpose(key2, cats) {
  if (key2 === "debt_paid") return { sign: "back", hue: "slate" };
  if (key2 === "refund") return { sign: "refund", hue: "rose" };
  const c = cats[key2];
  const words = c ? `${c.en} ${c.ru}` : "";
  for (const [re, sign, hue] of BY_WORDS) if (re.test(words)) return { sign, hue };
  return { sign: "tag", hue: "grey" };
}
function lookOf(o, cats) {
  if (o.count) return { sign: "count", hue: "grey" };
  if (o.kind === "from_you" || o.kind === "to_you") return { sign: "you", hue: "grey" };
  if (o.kind === "move") return { sign: "swap", hue: "grey" };
  if (o.kind === "fix") return { sign: "pencil", hue: "grey" };
  if (sideOf(o) === "in") return { sign: "in", hue: "green" };
  if (o.kind === "salary") return { sign: "person", hue: "navy" };
  return lookOfPurpose(purposeOf(o), cats);
}

// src/owner/tell.ts
var QUIET_MS = 3e4;
var MOST_MS = 3 * 6e4;
var MANY = 5;
var factsOf = (o) => [o.dir, o.f, o.kind === "count" ? "" : o.way, o.d].join("|");
var draftOf = (o) => [factsOf(o), o.kind, o.cat ?? "", o.who ?? "", o.owe ?? "", o.note ?? "", o.job?.n ?? "", o.lines?.length ?? 0].join("|");
function wasOf(t, op) {
  if (!t?.first || !t.fixedAt) return void 0;
  const was = op.count ? { ...t.first.count && t.first.count.diff !== op.count.diff ? { diff: t.first.count.diff } : {} } : { ...t.first.f !== op.f ? { f: t.first.f } : {}, ...t.first.way !== op.way ? { way: t.first.way } : {}, ...t.first.d !== op.d ? { d: t.first.d } : {} };
  return Object.keys(was).length ? { ...was, at: t.fixedAt } : void 0;
}
function whatIsNew(feed, told, waiting, now) {
  const news = { fresh: [], changed: [], gone: [] };
  let next;
  const live = /* @__PURE__ */ new Set();
  const settled2 = (k, draft) => {
    const w = waiting.get(k);
    if (!w || w.draft !== draft) waiting.set(k, { draft, since: w?.since ?? now, at: now });
    const x = waiting.get(k);
    const due = Math.min(x.at + QUIET_MS, x.since + MOST_MS);
    if (due <= now) return true;
    next = Math.min(next ?? Infinity, due - now);
    return false;
  };
  for (const list of Object.values(feed.ops)) {
    for (const op of list) {
      live.add(op.k);
      const t = told.get(op.k);
      if (t && t.facts === factsOf(op)) waiting.delete(op.k);
      else if (settled2(op.k, draftOf(op))) {
        if (t) news.changed.push({ op, was: t.op });
        else news.fresh.push(op);
      }
    }
  }
  for (const t of told.values()) if (!live.has(t.k) && settled2(t.k, "gone")) news.gone.push(t.op);
  const waits = [...waiting].filter(([k]) => live.has(k) && !told.has(k) && !news.fresh.some((o) => o.k === k));
  if (waits.length && news.fresh.length + waits.length > MANY && news.fresh.some((o) => (waiting.get(o.k)?.since ?? now) + MOST_MS > now)) news.fresh = [];
  for (const k of [...waiting.keys()]) if (!live.has(k) && !told.has(k)) waiting.delete(k);
  news.fresh.sort((a, b) => a.at.localeCompare(b.at) || a.k.localeCompare(b.k));
  return { news, next };
}
var EMOJI = {
  part: "⚙️",
  oil: "🛢️",
  building: "🏢",
  person: "👷",
  bolt: "💡",
  pump: "⛽",
  wrench: "🔧",
  handshake: "🤝",
  truck: "🚚",
  cup: "☕",
  shield: "🛡️",
  bank: "🏦",
  paper: "📄",
  megaphone: "📣",
  phone: "📱",
  drop: "💧",
  alert: "⚠️",
  tag: "🏷️",
  back: "↩️",
  refund: "💸",
  in: "💰",
  you: "👤",
  swap: "🏦",
  pencil: "✏️",
  count: "🧮",
  credit: "⏳"
};
var CORRECTED = EMOJI.pencil;
var CANCELLED = "❌";
var SEVERAL = "📋";
var EVENING_SIGN = "🌙";
var dot = (...x) => x.filter(Boolean).join(" · ");
var lines = (...x) => x.filter(Boolean).join("\n");
var low = (s) => s.charAt(0).toLowerCase() + s.slice(1);
var up = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function together(list) {
  const out = [];
  const by = /* @__PURE__ */ new Map();
  for (const o of list) {
    const had = o.split ? by.get(o.split) : void 0;
    if (had) {
      had.push(o);
      continue;
    }
    const g = [o];
    if (o.split) by.set(o.split, g);
    out.push(g);
  }
  return out;
}
var moneyOf = (g) => {
  const paid = g.filter((o) => o.dir !== "none");
  return paid.length ? paid : g;
};
var own = (o) => o.kind === "from_you" || o.kind === "to_you" || o.kind === "move" || o.kind === "fix" || o.kind === "count";
var signOf = (g, cats) => EMOJI[moneyOf(g)[0].kind === "credit_buy" ? "credit" : lookOf(moneyOf(g)[0], cats).sign];
function figure(g) {
  const of2 = moneyOf(g);
  const plus = cameIn(of2[0]) || of2[0].kind === "fix" && of2[0].dir === "in";
  const minus = wentOut(of2[0]) || of2[0].kind === "fix" && of2[0].dir === "out";
  return `${plus ? "+" : minus ? "−" : ""}${sum(total(of2))} AED`;
}
function way(g, lang) {
  const of2 = moneyOf(g);
  if (own(of2[0])) return kindWord(of2[0], lang);
  return of2.every((o) => o.way === of2[0].way) ? wayWord(of2[0], lang) : void 0;
}
var headline = (g, cats, lang) => `${signOf(g, cats)} ${g[0].count ? dot(countWord(g[0].count, lang), kindWord(g[0], lang)) : dot(figure(g), way(g, lang))}`;
var carOf = (o) => o.job?.car ?? o.job?.plate;
var owed = (g) => {
  const o = g.find((x) => x.kind === "credit_buy");
  return o && (o.owe ?? (g.length === 1 || carOf(g[0]) ? o.who : void 0));
};
var owesWho = (g, lang) => {
  const who = owed(g);
  return who && fill(wordsOf(lang).owedTo, { who });
};
var byBank = (o, lang) => (o.kind === "from_you" || o.kind === "to_you") && o.after === void 0 && wayWord(o, lang);
function what(g, cats, lang) {
  const o = g[0];
  if (own(o)) return calm(o.count?.why ?? o.note ?? "");
  const name = titleOf(o, cats, lang);
  const kind = kindWord(o, lang);
  const rest = (o.kind === "salary" || o.kind === "debt_paid" || o.kind === "refund") && name !== kind ? kind : carOf(o) ?? (o.kind !== "customer" && o.who !== owed(g) ? o.who : void 0);
  return dot(name, rest?.toLowerCase() !== name.toLowerCase() && rest);
}
var dayOf = (o, lang, today) => o.d !== today && fill(wordsOf(lang).forDay, { day: dayText(o.d, lang, today) });
var inParts = (g, lang) => g.length > 1 && splitText(g, lang);
var why = (g, cats, lang, today, first) => {
  const day = dayOf(g[0], lang, today);
  const note = what(g, cats, lang);
  return up(dot(first, note, day && (first || note ? low(day) : day)));
};
function under(g, cats, lang, today, cash) {
  const w = wordsOf(lang);
  const o = g[0];
  if (own(o) && o.after !== void 0) return lines(why(g, cats, lang, today), `${w.cashNow}: ${sum(cash)}`);
  return lines(
    what(g, cats, lang),
    // (one line of facts, begun as a line is)
    up(dot(
      o.kind === "customer" && (o.pre || o.paid) && titleOf(o, cats, lang) !== kindWord(o, lang) && kindWord(o, lang),
      o.kind === "customer" && !o.pre && !!o.inv?.due && fill(w.stillToPay, { sum: sum(o.inv.due) }),
      byBank(o, lang),
      inParts(g, lang),
      owesWho(g, lang) || g.length === 1 && o.kind === "credit_buy" && w.notPaid,
      dayOf(o, lang, today)
    ))
  );
}
var tagOf = (g) => g.length > 1 ? g[0].split : g[0].k;
function messagesOf(news, head, lang) {
  const w = wordsOf(lang);
  const cash = head.cash.f;
  const many = (n) => fill(w.many, { n });
  const moved = (list) => dot(...sumsOf(list, lang));
  const names = (l) => {
    const each = l.map((g) => titleOf(g[0], head.cats, lang));
    const said = [...new Set(each)].slice(0, 2);
    const more = each.filter((x) => !said.includes(x)).length;
    return dot(...said, more > 0 && fill(w.more, { n: more }));
  };
  const out = [];
  const fresh = together(news.fresh);
  if (fresh.length > MANY) {
    const beside = ["from_you", "to_you", "credit_buy"].map((k) => [k, total(news.fresh.filter((o) => o.kind === k))]).filter(([, f]) => f > 0);
    const off = news.fresh.filter((o) => o.count?.diff).at(-1);
    out.push({
      title: `${SEVERAL} ${many(fresh.length)}`,
      body: lines(moved(news.fresh), ...beside.map(([k, f]) => `${w.kind[k]}: ${sum(f)}`), off && dot(kindWord(off, lang), countWord(off.count, lang).toLowerCase())) || names(fresh),
      tag: `many:${news.fresh.at(-1).k}`
    });
  } else for (const g of fresh) out.push({ title: headline(g, head.cats, lang), body: under(g, head.cats, lang, head.today, cash), tag: tagOf(g), open: g[0].k });
  const before = new Map(news.changed.map((x) => [x.op.k, x.was]));
  const changed = together(news.changed.map((x) => x.op));
  const gone = together(news.gone);
  const flood = changed.length + gone.length > MANY;
  if (flood && changed.length > 1) out.push({ title: `${CORRECTED} ${dot(w.corrected, many(changed.length))}`, body: names(changed), tag: `many:${changed.at(-1)[0].k}` });
  else
    for (const g of changed) {
      const [op] = g;
      const was = g.map((o) => before.get(o.k));
      const tag = tagOf(g);
      if (op.count) {
        out.push({ title: `${CORRECTED} ${dot(countWord(op.count, lang), kindWord(op, lang))}`, body: lines(why(g, head.cats, lang, head.today, dot(w.corrected, fill(w.was, { what: countWord(was[0].count, lang).toLowerCase() }))), `${w.cashNow}: ${sum(cash)}`), tag, open: op.k });
        continue;
      }
      const parts3 = inParts(was, lang) !== inParts(g, lang) && inParts(was, lang);
      const old = [parts3 || total(was) !== total(g) && sum(total(was)), !parts3 && was[0].way !== op.way && wayWas(was[0], lang), was[0].d !== op.d && dayText(was[0].d, lang, head.today)].filter(Boolean).join(", ");
      const on = dayOf(op, lang, head.today);
      out.push({
        title: `${CORRECTED} ${dot(w.corrected, figure(g))}`,
        body: lines(what(g, head.cats, lang), up(dot(inParts(g, lang) || way(g, lang), (op.kind === "from_you" || op.kind === "to_you") && (was[0].way !== op.way || op.after === void 0) && wayWord(op, lang), owesWho(g, lang), on && low(on), old && fill(w.was, { what: old })))),
        tag,
        open: op.k
      });
    }
  if (flood && gone.length > 1) out.push({ title: `${CANCELLED} ${dot(w.cancelled, many(gone.length))}`, body: names(gone), tag: `many:${gone.at(-1)[0].k}` });
  else
    for (const g of gone) {
      const [op] = g;
      out.push({
        title: `${CANCELLED} ${dot(w.cancelled, op.count ? kindWord(op, lang) : figure(g))}`,
        body: lines(
          op.count ? `${w.cashNow}: ${sum(cash)}` : dot(own(op) && kindWord(op, lang), what(g, head.cats, lang)),
          // (a debt that is no more is said as it was: a figure with no sign, or its part that was money, does not say it)
          up(dot(...g.some((o) => o.kind === "credit_buy") ? [inParts(g, lang) || way(g, lang), owesWho(g, lang)] : [], dayOf(op, lang, head.today)))
        ),
        tag: tagOf(g)
      });
    }
  return out;
}
function sumsOf(list, lang) {
  const w = wordsOf(lang);
  const i = total(list.filter(cameIn));
  const o = total(list.filter(wentOut));
  return [...i > 0 ? [`${w.in} ${sum(i)}`] : [], ...o > 0 ? [`${w.out} ${sum(o)}`] : []];
}
function dayMessage(feed, day, lang, since) {
  const w = wordsOf(lang);
  const ops = (feed.ops[day.slice(0, 7)] ?? []).filter((o) => o.d === day);
  const late = since ? Object.values(feed.ops).flatMap((l) => l.filter((o) => o.d < day && o.at > since)) : [];
  if (!ops.length && !late.length) return void 0;
  const both = [...late.sort((a, b) => a.at.localeCompare(b.at)), ...ops];
  const count = both.filter((o) => o.count).pop()?.count;
  const ofKind = (k) => total(both.filter((o) => o.kind === k));
  return {
    title: `${EVENING_SIGN} ${dayHead(day, lang, feed.head.today)}`,
    body: lines(
      dot(...sumsOf(ops, lang)),
      sumsOf(late, lang).length > 0 && fill(w.dayAlso, { what: dot(...sumsOf(late, lang).map(low)) }),
      ...["from_you", "to_you", "credit_buy"].map((k) => ofKind(k) > 0 && `${w.kind[k]}: ${sum(ofKind(k))}`),
      // (counted and it did not match: said beside the cash itself)
      dot(`${w.cashNow}: ${sum(feed.head.cash.f)}`, !!count?.diff && countWord(count, lang).toLowerCase())
    ),
    tag: `day:${day}`,
    open: `day:${day}`
  };
}

// src/domain/jobDay.ts
function jobMoment(j, now = nowIso()) {
  if (!j.order.backdated) return now;
  let last = j.order.arrivedAt ?? j.order.createdAt;
  for (const i of j.invoices) if (i.issuedAt > last) last = i.issuedAt;
  for (const p of j.payments) if (p.receivedAt > last) last = p.receivedAt;
  return last < now ? last : now;
}

// src/domain/stages.ts
var STAGES = [
  "booked",
  "intake",
  "diagnostics",
  "awaiting_approval",
  "awaiting_parts",
  "in_progress",
  "quality_check",
  "ready",
  "delivered",
  "closed"
];
var FORWARD = {
  booked: ["intake", "cancelled"],
  intake: ["diagnostics", "ready", "closed"],
  diagnostics: ["awaiting_approval", "ready", "closed"],
  awaiting_approval: ["awaiting_parts", "in_progress", "ready", "closed"],
  awaiting_parts: ["in_progress", "ready", "closed"],
  in_progress: ["awaiting_parts", "quality_check", "ready", "closed"],
  quality_check: ["ready", "closed"],
  ready: ["delivered", "closed"],
  delivered: ["closed"],
  closed: [],
  cancelled: []
};
function stageIndex(s) {
  return STAGES.indexOf(s);
}
function isBackward(from, to) {
  const fi = stageIndex(from);
  const ti = stageIndex(to);
  return fi > ti && ti >= stageIndex("diagnostics") && fi <= stageIndex("ready") && from !== "cancelled" && to !== "cancelled";
}
function approvedParts(items) {
  return items.filter((i) => i.kind === "part" && i.approvalState === "approved" && !i.customerSupplied);
}
function partsReady(items) {
  return !approvedParts(items).some((i) => i.procurementStatus === "ordered" || i.procurementStatus === "in_transit");
}
function checkTransition(from, to, ctx) {
  if (from === to) return { ok: false, reason: "stageErr.same" };
  if (isBackward(from, to)) return { ok: true };
  if (!FORWARD[from].includes(to)) return { ok: false, reason: "stageErr.notAllowed" };
  const approved = ctx.items.filter((i) => i.approvalState === "approved");
  switch (to) {
    case "cancelled":
      return { ok: true };
    case "intake":
      return { ok: true };
    case "diagnostics":
      return { ok: true };
    case "awaiting_approval":
      return ctx.sentVersions > 0 ? { ok: true } : { ok: false, reason: "stageErr.noVersionSent" };
    case "awaiting_parts":
      return approved.length > 0 ? { ok: true } : { ok: false, reason: "stageErr.nothingApproved" };
    case "in_progress":
      if (approved.length === 0) return { ok: false, reason: "stageErr.nothingApproved" };
      return partsReady(ctx.items) ? { ok: true } : { ok: false, reason: "stageErr.partsMissing" };
    case "quality_check":
      if (ctx.items.some(isAwaitingClient)) return { ok: false, reason: "stageErr.awaitingClient" };
      return approved.every((i) => i.done) ? { ok: true } : { ok: false, reason: "stageErr.workNotDone" };
    case "ready":
      if (ctx.invoiced) return { ok: true };
      if (from === "awaiting_approval") {
        return ctx.order.outcome === "repair_declined" ? { ok: true } : { ok: false, reason: "stageErr.notAllowed" };
      }
      return ctx.qcComplete ? { ok: true } : { ok: false, reason: "stageErr.qcIncomplete" };
    case "delivered":
      return ctx.amountDueFils <= 0 || ctx.debtSigned ? { ok: true } : { ok: false, reason: "stageErr.unpaid" };
    case "closed":
      if (ctx.order.waived) return { ok: true };
      if (ctx.reissue && !nothingToBill(ctx.items)) return { ok: false, reason: "stageErr.noInvoice" };
      if (from === "delivered") return ctx.amountDueFils <= 0 ? { ok: true } : { ok: false, reason: "stageErr.unpaid" };
      if (!ctx.invoiced) return nothingToBill(ctx.items) ? { ok: true } : { ok: false, reason: "stageErr.noInvoice" };
      return ctx.amountDueFils <= 0 || ctx.debtSigned ? { ok: true } : { ok: false, reason: "stageErr.unpaid" };
    default:
      return { ok: false, reason: "stageErr.notAllowed" };
  }
}

// src/owner/pay.ts
var GOT_WAYS = ["cash", "transfer", "cheque"];
var ID = /^[A-Za-z0-9_-]{8,40}$/;
var DAY = /^\d{4}-\d{2}-\d{2}$/;
var BACK_DAYS = 366;
var gotId = (id) => `own-${id}`;
var realDay = (d) => DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && (/* @__PURE__ */ new Date(`${d}T00:00:00Z`)).toISOString().slice(0, 10) === d;
function gotBefore(r, id) {
  if (!ID.test(String(id))) return void 0;
  const at = gotId(id);
  return r.payments.some((p) => p.id === at) ? `payment:${at}` : r.incomes.some((i) => i.id === at) ? `income:${at}` : void 0;
}
var of = (list, orderId) => list.filter((x) => x.orderId === orderId);
var event = (id, orderId, at, type, payload) => ({ t: "events", k: id, d: { id, orderId, at, type, payload } });
var later = (iso, ms) => new Date(Date.parse(iso) + ms).toISOString();
function logged(table, rec, act, at) {
  const fields = table === "payments" ? ["orderId", "kind", "method", "amountFils", "receivedAt"] : ["date", "category", "method", "amountFils", "customerId"];
  const said = Object.fromEntries(fields.flatMap((f) => rec[f] === void 0 ? [] : [[f, rec[f]]]));
  const id = `${rec.id}-${act}`;
  return { t: "moneyLog", k: id, d: { id, at, rec: `${table}:${rec.id}`, table, recId: rec.id, act, ...act === "add" ? { now: said } : { was: said } } };
}
var carOf2 = (r, order) => {
  const v = order && r.vehicles.find((x) => x.id === order.vehicleId);
  return v ? [[v.make, v.model].filter(Boolean).join(" "), hasPlate(v.plate) ? formatPlate(v.plate, "en") : ""].filter(Boolean).join(" ") : "";
};
var WAYS = { ru: { cash: "наличными", transfer: "переводом", cheque: "чеком" }, en: { cash: "in cash", transfer: "by transfer", cheque: "by cheque" } };
var SAYS = { ru: { got: "👤 Владелец получил {sum} AED {way}", off: "❌ Владелец отменил свою оплату {sum} AED" }, en: { got: "👤 The owner got {sum} AED {way}", off: "❌ The owner cancelled his payment of {sum} AED" } };
function newsOf(r, rec, at, lang, orders, off = false) {
  const one = orders.length === 1 ? orders[0] : void 0;
  const c = r.customers.find((x) => x.id === rec.customerId);
  return {
    id: `owner:${rec.id}`,
    kind: off ? "ownerOff" : "ownerPaid",
    title: fill(SAYS[lang][off ? "off" : "got"], { sum: sum(rec.amountFils), way: WAYS[lang][rec.byOwner.way] }),
    body: [customerTitle(c), carOf2(r, one), orders.map((o) => `№${o.number}`).slice(0, 4).join(", ") + (orders.length > 4 ? "…" : "")].filter(Boolean).join(" · "),
    ...orders[0] ? { orderId: orders[0].id } : {},
    at
  };
}
function settled(r, order, payments, at, id) {
  const items = of(r.items, order.id);
  const invoices = of(r.invoices, order.id);
  const due = orderDue(order, items, asGiven(invoices), payments);
  if (due > 0) return [];
  const out = openDebts(r, order.id).map((d) => ({ t: "debts", k: d.id, d: { ...d, status: "paid" } }));
  const may = checkTransition(order.stage, "closed", { order, items, intakeDone: true, sentVersions: 0, amountDueFils: due, debtSigned: false, qcComplete: true, invoiced: !!activeInvoice(invoices), reissue: reissueDue(invoices) });
  if (order.stage !== "delivered" || !may.ok) return out;
  const moment = jobMoment({ order, invoices, payments }, at);
  out.push({ t: "orders", k: order.id, d: { ...order, stage: "closed", stageChangedAt: moment, updatedAt: at, closedAt: order.closedAt ?? moment } });
  if (id) out.push(event(`${id}-closed`, order.id, later(at, 1), "stage", { from: "delivered", to: "closed", backward: false }));
  return out;
}
var openDebts = (r, orderId) => of(r.debts, orderId).filter((d) => d.status === "open");
function ownerSettled(r, now) {
  const jobs = new Set(r.payments.filter((p) => p.byOwner && p.method === "outside").map((p) => p.orderId));
  return r.orders.filter((o) => o.stage === "delivered" && jobs.has(o.id)).flatMap((o) => settled(r, o, of(r.payments, o.id), now));
}
function ownerGot(r, ask, now, counter, lang = "ru") {
  const today = dubaiDate(now);
  const d = ask.d ?? today;
  const bad = { no: "bad" };
  if (!ID.test(String(ask.id)) || !Number.isSafeInteger(ask.f) || ask.f <= 0 || !GOT_WAYS.includes(ask.way) || typeof d !== "string" || !realDay(d)) return bad;
  if (d > today || Date.parse(today) - Date.parse(d) > BACK_DAYS * 864e5) return bad;
  if (!ask.inv === !ask.c) return bad;
  const id = gotId(ask.id);
  const byOwner = { way: ask.way, at: now };
  const receivedAt = d === today ? now : `${d}T08:00:00.000Z`;
  const year = Number(today.slice(0, 4));
  const name = `receipt-owner-${year}`;
  let n = counter(name)?.value ?? 0;
  const payment = (pid, order, f, more = {}) => ({
    id: pid,
    orderId: order.id,
    customerId: order.customerId,
    kind: "payment",
    method: "outside",
    amountFils: f,
    receiptNumber: formatDocNumber("RCO", year, ++n),
    receivedAt,
    typedAt: now,
    byOwner,
    ...more
  });
  const paidOn = (made, order, more = {}) => {
    const settles = settled(r, order, [...of(r.payments, order.id), made], now, made.id);
    const debts = settles.flatMap((c) => c.t === "debts" ? [c.k] : []);
    const p = debts.length ? { ...made, byOwner: { ...byOwner, debts } } : made;
    return [
      { t: "payments", k: p.id, d: p },
      event(`${p.id}-paid`, order.id, now, "payment", { kind: p.kind, method: p.method, amount: p.amountFils, receipt: p.receiptNumber, byOwner: ask.way, ...more }),
      logged("payments", p, "add", now),
      ...settles
    ];
  };
  if (ask.inv) {
    const invoice = r.invoices.find((i) => i.id === ask.inv);
    const order = invoice && r.orders.find((o) => o.id === invoice.orderId);
    if (!invoice || !order) return { no: "none" };
    const given = asGiven(of(r.invoices, order.id));
    if (activeInvoice(given)?.id !== invoice.id) return { no: "none" };
    const due2 = Math.min(invoice.totalFils, orderDue(order, of(r.items, order.id), given, of(r.payments, order.id)));
    if (due2 <= 0) return { no: "none" };
    if (ask.f > due2) return { no: "over", due: due2 };
    const p = payment(id, order, ask.f);
    const changes2 = paidOn(p, order);
    return { k: `payment:${id}`, changes: [...changes2, { t: "counters", k: name, d: { name, value: n } }], news: newsOf(r, p, now, lang, [order]) };
  }
  const customer = r.customers.find((c) => c.id === ask.c);
  if (!customer) return { no: "none" };
  const orders = r.orders.filter((o) => o.customerId === customer.id);
  const by = (list) => new Map(orders.map((o) => [o.id, of(list, o.id)]));
  const jobs = withPeople(jobsOwing({ orders, invoices: by(asGiven(r.invoices)), payments: by(r.payments), items: by(r.items), debts: by(r.debts) }), /* @__PURE__ */ new Map([[customer.id, customer]]), new Map(r.vehicles.map((v) => [v.id, v])));
  const old = historyDues(
    r.historyInvoices.filter((h) => h.customerId === customer.id),
    r.incomes.filter((i) => i.customerId === customer.id)
  );
  const queue = debtQueue(jobs, old);
  const due = queue.reduce((s, x) => s + x.dueFils, 0);
  if (due <= 0) return { no: "none" };
  if (ask.f > due) return { no: "over", due };
  const { parts: parts3 } = spread(ask.f, queue);
  const historyParts = parts3.flatMap((p) => {
    const invoiceId = historyKeyOf(p.key);
    return invoiceId ? [{ invoiceId, amountFils: p.amountFils }] : [];
  });
  const income = { id, date: d, category: "debt", amountFils: ask.f, method: "outside", customerId: customer.id, createdAt: now, ...historyParts.length ? { historyParts } : {}, byOwner };
  const changes = [{ t: "incomes", k: id, d: income }, logged("incomes", income, "add", now)];
  const paid = [];
  for (const part of parts3) {
    const order = historyKeyOf(part.key) ? void 0 : orders.find((o) => o.id === part.key);
    if (!order) continue;
    paid.push(order);
    changes.push(...paidOn(payment(`${id}-${paid.length}`, order, part.amountFils, { incomeId: id }), order, { debt: true }));
  }
  if (paid.length) changes.push({ t: "counters", k: name, d: { name, value: n } });
  return { k: `income:${id}`, changes, news: newsOf(r, income, now, lang, paid) };
}
function gotRecord(r, k) {
  const [source, id] = [k.slice(0, k.indexOf(":")), k.slice(k.indexOf(":") + 1)];
  const rec = source === "payment" ? r.payments.find((p) => p.id === id && !p.incomeId) : source === "income" ? r.incomes.find((i) => i.id === id && !i.voidedAt) : void 0;
  return rec?.byOwner && rec.method === "outside" ? rec : void 0;
}
function ownerUngot(r, k, now, lang = "ru") {
  const rec = gotRecord(r, k);
  if (!rec) return { no: "none" };
  const mine = "orderId" in rec && "receiptNumber" in rec ? [rec] : r.payments.filter((p) => p.incomeId === rec.id);
  const out = [];
  if (!mine.includes(rec)) out.push({ t: "incomes", k: rec.id, d: null }, logged("incomes", rec, "delete", now));
  for (const p of mine) out.push({ t: "payments", k: p.id, d: null }, logged("payments", p, "delete", now));
  const gone = new Set(mine.map((p) => p.id));
  const orders = [];
  for (const orderId of new Set(mine.map((p) => p.orderId))) {
    const order = r.orders.find((o) => o.id === orderId);
    if (!order) continue;
    orders.push(order);
    const payments = of(r.payments, orderId).filter((p) => !gone.has(p.id));
    if (paidNet(payments) < 0) return { no: "moved" };
    const items = of(r.items, orderId);
    const invoices = asGiven(of(r.invoices, orderId));
    if (order.waived) {
      const fils = Math.max(0, orderDue({ imported: order.imported }, items, invoices, payments));
      if (fils !== order.waived.fils) out.push({ t: "orders", k: orderId, d: { ...order, waived: { ...order.waived, fils } } });
      continue;
    }
    const due = orderDue(order, items, invoices, payments);
    const signed = new Set(mine.flatMap((p) => p.orderId === orderId ? p.byOwner?.debts ?? [] : []));
    const again = due > 0 ? of(r.debts, orderId).filter((d) => d.status === "paid" && signed.has(d.id)) : [];
    for (const d of again) out.push({ t: "debts", k: d.id, d: { ...d, status: "open" } });
    if (!isCustomerDebt(order, due)) continue;
    if (order.stage === "closed") {
      out.push({ t: "orders", k: orderId, d: { ...order, stage: "delivered", stageChangedAt: now, updatedAt: now } });
      out.push(event(`${rec.id}-back-${order.number}`, orderId, now, "stage", { from: "closed", to: "delivered", reason: "payment" }));
    }
    const debts = of(r.debts, orderId);
    if (again.length || debts.some((d) => d.status === "open")) continue;
    const paid = debts.filter((d) => d.status === "paid").sort((a, b) => b.signedAt.localeCompare(a.signedAt))[0];
    if (paid) out.push({ t: "debts", k: paid.id, d: { ...paid, status: "open" } });
  }
  return { k, changes: out, news: newsOf(r, rec, now, lang, orders, true) };
}
export {
  OWNER_TABLES,
  boxNow,
  dayMessage,
  dubaiDate,
  dubaiTime,
  factsOf,
  gotBefore,
  gotRecord,
  hashOf,
  invoiceKept,
  invoicePaper,
  isOwnerSlot,
  messagesOf,
  ownerFeed,
  ownerGot,
  ownerSettled,
  ownerUngot,
  wasOf,
  whatIsNew,
  wordsOf
};
