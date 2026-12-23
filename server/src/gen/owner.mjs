// Made by app/scripts/owner-server.cjs from app/src/owner/server.ts (`npm run owner:server`). Not edited by hand.

// src/domain/dates.ts
var TZ = "Asia/Dubai";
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
function itemAmounts(item) {
  const before = amountsBeforeOff(item);
  const off = item.lineOff;
  if (!off || item.kind === "discount" || item.customerSupplied || before.gross <= 0) return before;
  const gross = Math.max(0, "pctBp" in off ? before.gross - roundFils(before.gross * Math.min(1e4, Math.max(0, off.pctBp)) / 1e4) : before.gross - Math.min(before.gross, Math.max(0, off.grossFils)));
  return item.vatRateBp > 0 ? fromGross(gross, item.vatRateBp) : fromNet(gross, 0);
}
function amountsBeforeOff(item) {
  if (item.customerSupplied) return fromNet(0, item.vatRateBp);
  const signed2 = (x) => item.kind === "discount" ? -Math.abs(x) : x;
  if (item.unitGrossFils !== void 0 && item.vatRateBp > 0) {
    return fromGross(signed2(roundFils(item.qty * item.unitGrossFils)), item.vatRateBp);
  }
  return fromNet(signed2(roundFils(item.qty * item.unitPriceFils)), item.vatRateBp);
}
function itemRangeGross(item) {
  const actual = itemAmounts(item).gross;
  if (item.block !== "B" || item.bNeeded === true || item.approvalState === "approved") return { min: actual, max: actual };
  const min = item.priceMinFils !== void 0 ? fromNet(item.priceMinFils, item.vatRateBp).gross : actual;
  const max = item.priceMaxFils !== void 0 ? fromNet(item.priceMaxFils, item.vatRateBp).gross : actual;
  return { min: Math.min(min, max), max: Math.max(min, max) };
}
function isAwaitingDisassembly(item) {
  return item.approvalState === "pending" && item.block === "B" && !!item.bChoice && item.bNeeded === void 0;
}
function isAwaitingClient(item) {
  return item.approvalState === "pending" && !isAwaitingDisassembly(item);
}
function summarize(items) {
  const s = {
    fixedGross: 0,
    minGross: 0,
    maxGross: 0,
    recommendedGross: 0,
    approvedGross: 0,
    pendingGross: 0,
    declinedGross: 0
  };
  let bMin = 0;
  let bMax = 0;
  for (const i of items) {
    const g = itemAmounts(i).gross;
    if (i.approvalState === "cancelled") continue;
    if (i.approvalState === "declined") {
      s.declinedGross += g;
      continue;
    }
    if (i.approvalState === "approved") {
      s.approvedGross += g;
      s.fixedGross += g;
      continue;
    }
    if (i.block === "A") s.fixedGross += g;
    else if (i.block === "B") {
      const r = itemRangeGross(i);
      bMin += r.min;
      bMax += r.max;
    } else s.recommendedGross += g;
    if (isAwaitingClient(i)) s.pendingGross += i.block === "B" ? itemRangeGross(i).max : g;
  }
  s.minGross = s.fixedGross + bMin;
  s.maxGross = s.fixedGross + bMax;
  return s;
}

// src/domain/lineDetail.ts
var WARRANTY = new RegExp("(?<![\\p{L}\\p{N}])(?:(?:WITH\\s+)?(\\d{1,2})\\s*(MONTHS?|MON|MTHS?|M|МЕС\\p{L}*|DAYS?|ДН\\p{L}*|ДЕН\\p{L}*|YEARS?|YRS?|ГОД\\p{L}*|ЛЕТ)\\s*(?:OF\\s+)?(?:WARRANTY|WARANTY|GUARANTEE|ГАРАНТИ\\p{L}*)|(?:WARRANTY|WARANTY|GUARANTEE|ГАРАНТИ\\p{L}*)\\s*:?\\s*(\\d{1,2})\\s*(MONTHS?|MON|MTHS?|M|МЕС\\p{L}*|DAYS?|ДН\\p{L}*|ДЕН\\p{L}*|YEARS?|YRS?|ГОД\\p{L}*|ЛЕТ)|NO\\s+(?:WARRANTY|GUARANTEE)|БЕЗ\\s+ГАРАНТИИ)(?![\\p{L}\\p{N}])", "iu");

// src/domain/invoice.ts
function paidNet(payments) {
  let sum2 = 0;
  for (const p of payments) sum2 += p.kind === "refund" ? -p.amountFils : p.amountFils;
  return sum2;
}
function activeInvoice(invoices) {
  return invoices.filter((i) => i.type !== "credit_note" && i.status === "issued" && !i.amending).sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))[0];
}
function amountDue(approvedGross, invoices, payments) {
  const inv = activeInvoice(invoices);
  const base = inv ? inv.totalFils : approvedGross;
  return base - paidNet(payments);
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
  const of = new Set(words(a));
  return words(b).some((w) => of.has(w));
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
function debtorLateDays(d, today) {
  let most = 0;
  const see = (due) => {
    if (due && overdue(due, today)) most = Math.max(most, daysBetween(due, today));
  };
  if (billingOf(d.customer) === "month") for (const m of d.months) see(accountDue(m.month, payDayOf(d.customer)));
  else for (const c of d.cars) for (const j of c.jobs) see(debtDueOf(j, d.customer));
  return most;
}
function orderDue(order, items, invoices, payments) {
  if (order.imported?.history) return 0;
  const due = amountDue(summarize(items).approvedGross, invoices, payments);
  return order.waived ? Math.min(0, due) : due;
}
var isCustomerDebt = (order, dueFils) => (order.stage === "delivered" || order.stage === "closed") && dueFils > 0;
var mayOwe = (o) => (o.stage === "delivered" || o.stage === "closed") && !o.imported?.history && !o.waived;
function jobsOwing(s) {
  return s.orders.filter(mayOwe).flatMap((order) => {
    const inv = s.invoices.get(order.id) ?? [];
    const items = s.items.get(order.id) ?? [];
    const dueFils = orderDue(order, items, inv, s.payments.get(order.id) ?? []);
    if (!isCustomerDebt(order, dueFils)) return [];
    const signed2 = (s.debts.get(order.id) ?? []).filter((d) => d.status === "open").sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
    const active = activeInvoice(inv);
    const totalFils = active ? active.totalFils : summarize(items).approvedGross;
    return [{ order, dueFils, totalFils, since: active?.issuedAt ?? order.deliveredAt ?? order.closedAt ?? order.createdAt, workedAt: order.arrivedAt ?? order.createdAt, ...active ? { invoicedAt: active.issuedAt } : {}, dueDate: signed2?.dueDate }];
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
  const key = opKey(e.source, e.id);
  const tag = ctx.tags.get(key);
  const rec = recordedType(e, ctx);
  const hand = tag?.type ? handType(tag.type, e) : void 0;
  const type = hand ?? rec.type;
  const recorded = ctx.recordedAt.get(key);
  const time = recorded && dubaiDate(recorded) === e.date ? dubaiTime(recorded) : void 0;
  const signed2 = e.kind === "in" ? e.amountFils : -e.amountFils;
  const code = e.source === "expense" ? ctx.expenseCodes.get(e.category) : e.source === "credit" ? ctx.expenseCodes.get(e.credit?.categoryId ?? "") : e.source === "income" ? e.category : void 0;
  const canFund = e.kind === "out" && (e.purse === "cash" || e.purse === "card") && type !== "cash_adjustment" && type !== "internal_transfer";
  const funds = canFund ? (tag?.funds ?? []).filter((f) => f.fils > 0) : [];
  return {
    key,
    source: e.source,
    id: e.id,
    date: e.date,
    at: e.at,
    time,
    kind: e.kind,
    amountFils: e.amountFils,
    cash: e.purse === "cash" ? signed2 : 0,
    bank: e.purse === "card" ? signed2 : 0,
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
    splitId: e.splitId
  };
}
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
    customerId: i.customerId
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
      ...linkOf(p.orderId, void 0, p.customerId)
    });
  }
  for (const i of input.incomes) {
    if (i.voidedAt) continue;
    raw.push({ ...incomeEntry(i), ...linkOf(i.orderId, i.vehicleId, i.customerId) });
  }
  const expenses = new Map(input.expenses.map((e) => [e.id, e]));
  const paid = /* @__PURE__ */ new Map();
  const owed = (e) => {
    const to = input.owed ? owedToOf(e, input.owed) : void 0;
    const shop = shopBeside(e, to);
    return { owedTo: to?.name, ...shop ? { shop } : {} };
  };
  for (const c of input.creditPayments ?? []) if (!c.voidedAt) paid.set(c.expenseId, (paid.get(c.expenseId) ?? 0) + c.amountFils);
  const salaries = new Map((input.salaries ?? []).filter((p) => p.expenseId).map((p) => [p.expenseId, p]));
  for (const e of input.expenses) {
    if (e.voidedAt) continue;
    const left = e.method === "credit" ? { leftFils: Math.max(0, e.amountFils - (paid.get(e.id) ?? 0)), ...owed(e) } : e.lenderId ? owed(e) : {};
    const sp = salaries.get(e.id);
    const shown = sp && e.note === machineNote(sp) ? { ...e, note: void 0 } : e;
    raw.push({ ...expenseEntry(shown), ...left, ...linkOf(e.orderId, e.vehicleId, e.customerId), ...sp ? { salary: salaryOf(sp) } : {} });
  }
  for (const c of input.creditPayments ?? []) {
    const e = expenses.get(c.expenseId);
    if (c.voidedAt || !e) continue;
    raw.push({ ...creditEntry(c, e), ...owed(e), ...linkOf(e.orderId, e.vehicleId, e.customerId) });
  }
  for (const m of input.movements) {
    if (m.paymentId || m.expenseId || m.incomeId || m.creditPaymentId) continue;
    raw.push({ ...movementEntry(m), ...linkOf(m.orderId) });
  }
  for (const c of input.closings) {
    const date = dubaiDate(c.closedAt);
    raw.push({
      id: c.id,
      source: "closing",
      at: sortKey(date, c.closedAt),
      date,
      kind: c.diffFils < 0 ? "out" : "in",
      purse: "cash",
      amountFils: Math.abs(c.diffFils),
      category: "closing",
      note: c.comment,
      closing: { actualFils: c.actualFils, diffFils: c.diffFils }
    });
  }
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
  /** What happened to the money — the first words of a notification. */
  did: {
    in: "Came in {sum}",
    out: "Went out {sum}",
    youIn: "You received {sum}",
    youOut: "You paid {sum}",
    toYou: "Handed to you {sum}",
    fromYou: "Received from you {sum}",
    credit: "Bought on credit {sum}",
    toBank: "Moved to the bank {sum}",
    toBox: "Taken from the bank {sum}",
    fix: "Cash corrected {sum}",
    even: "Cash counted: it matched",
    short: "Cash counted: {sum} short",
    over: "Cash counted: {sum} over"
  },
  notPaid: "Not paid yet",
  owedTo: "owed to {who}",
  paidFull: "paid in full",
  stillToPay: "{sum} still to pay",
  /** («Counted» is said of the banknotes only.) */
  notCounted: "It is out of the totals now",
  /** The evening: «Today: in 1,522.50, out 1,241.25 AED». */
  dayIs: "{day}: {what} AED",
  dayIn: "in {sum}",
  dayOut: "out {sum}",
  /** Written down after yesterday's evening, for days before today. */
  dayAlso: "For earlier days: {what} AED",
  notCountedAll: "They are out of the totals now",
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
  helloTitle: "Notifications are on",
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
  way: { cash: "Наличные", card: "Карта", transfer: "Перевод", cheque: "Чек", youIn: "Заплатили вам", youOut: "Заплатили вы", credit: "В долг" },
  by: { cash: "наличными", card: "картой", transfer: "переводом", cheque: "чеком", you: "вами", youIn: "вам", credit: "в долг" },
  count: { even: "Сошлось", short: "Не хватило {sum}", over: "Лишних {sum}" },
  did: {
    in: "Пришло {sum}",
    out: "Ушло {sum}",
    youIn: "Вы получили {sum}",
    youOut: "Вы заплатили {sum}",
    toYou: "Передано вам {sum}",
    fromYou: "Получено от вас {sum}",
    credit: "Куплено в долг {sum}",
    toBank: "Отдано в банк {sum}",
    toBox: "Взято из банка {sum}",
    fix: "Наличные исправлены {sum}",
    even: "Наличные пересчитаны: сошлось",
    short: "Наличные пересчитаны: не хватило {sum}",
    over: "Наличные пересчитаны: лишних {sum}"
  },
  notPaid: "Ещё не оплачено",
  owedTo: "гараж должен: {who}",
  paidFull: "оплачено полностью",
  stillToPay: "осталось доплатить {sum}",
  notCounted: "В суммы больше не входит",
  dayIs: "{day}: {what} AED",
  dayIn: "пришло {sum}",
  dayOut: "ушло {sum}",
  dayAlso: "За прошлые дни: {what} AED",
  notCountedAll: "В суммы больше не входят",
  forDay: "{day}",
  corrected: "Исправлено",
  was: "было {what}",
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
  helloTitle: "Уведомления включены",
  helloBody: "Здесь будет каждая операция."
};
var DICT = { en: EN, ru: RU };
var wordsOf = (lang) => DICT[lang] ?? EN;
var fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));
function sum(fils) {
  const a = Math.abs(Math.round(fils));
  return `${Math.round(fils) < 0 ? "−" : ""}${String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${String(a % 100).padStart(2, "0")}`;
}
var signed = (o) => `${o.f === 0 ? "" : o.dir === "in" ? "+" : o.dir === "out" ? "−" : ""}${sum(o.f)}`;
var LOCALE = { en: "en-GB", ru: "ru-RU" };
var fmts = /* @__PURE__ */ new Map();
var fmt = (lang, key, o) => {
  const k = `${lang} ${key}`;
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
function calm(text) {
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
      return o.who || o.job?.who || o.job?.car || kindWord(o, lang);
    case "refund":
      return o.who || o.job?.who || kindWord(o, lang);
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
function didWord(o, lang, f = o.f) {
  const w = wordsOf(lang).did;
  if (o.kind === "count") return o.count.diff === 0 ? w.even : fill(o.count.diff < 0 ? w.short : w.over, { sum: sum(Math.abs(o.count.diff)) });
  const say = o.kind === "from_you" ? w.fromYou : o.kind === "to_you" ? w.toYou : o.kind === "credit_buy" ? w.credit : o.kind === "move" ? o.dir === "in" ? w.toBox : w.toBank : o.kind === "fix" ? w.fix : o.way === "you" ? o.dir === "in" ? w.youIn : w.youOut : o.dir === "in" ? w.in : w.out;
  return fill(say, { sum: `${o.kind === "fix" ? signed({ dir: o.dir, f }) : sum(f)} AED` });
}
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
var isPaperSlot = (slot) => PAPER_SLOTS.has(slot);
function groupBy(list, key) {
  const by = /* @__PURE__ */ new Map();
  for (const x of list) {
    const k = key(x);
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
  const owed = owedIndex(r.suppliers, r.lenders);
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
    owed,
    salaries: r.salaryPayments
  });
  const recordedAt = recordedAtOf({ payments: r.payments, incomes: r.incomes, expenses: r.expenses, creditPayments: r.creditPayments, movements: r.cashMovements, closings: r.cashClosings });
  const owner = ownerSetupOf(settings, r.incomeCategories);
  const customers = new Map(r.customers.map((c) => [c.id, c]));
  const vehicles = new Map(r.vehicles.map((v) => [v.id, v]));
  const employees = new Map(r.employees.map((e) => [e.id, e]));
  const orders = new Map(r.orders.map((o) => [o.id, o]));
  const invoicesOf = groupBy(r.invoices, (i) => i.orderId);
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
  const expenses = new Map(r.expenses.map((e) => [e.id, e]));
  const spread = groupBy(
    r.payments.filter((p) => p.incomeId),
    (p) => p.incomeId
  );
  const carOf = (vehicleId) => {
    const v = vehicleId ? vehicles.get(vehicleId) : void 0;
    if (!v) return {};
    const car = [v.make, v.model].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    return { ...car ? { car } : {}, ...hasPlate(v.plate) ? { plate: formatPlate(v.plate, "en") } : {} };
  };
  const jobOf = (orderId, vehicleId) => {
    const o = orderId ? orders.get(orderId) : void 0;
    if (o) {
      const who = nameOf(customerTitle(customers.get(o.customerId)));
      return { n: o.number, ...carOf(o.vehicleId), ...who ? { who } : {} };
    }
    const car = carOf(vehicleId);
    return car.car || car.plate ? { n: 0, ...car } : void 0;
  };
  const dueOf = (o) => orderDue(o, itemsOf.get(o.id) ?? [], invoicesOf.get(o.id) ?? [], paymentsOf.get(o.id) ?? []);
  const cats = {};
  const cat = (key, c) => {
    if (!c) return void 0;
    cats[key] ??= { en: calm(c.nameEn || c.nameRu), ru: calm(c.nameRu || c.nameEn) };
    return key;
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
    if (kind === "credit_buy" && o.counterparty && nameOf(o.counterparty) !== who) out.owe = nameOf(o.counterparty);
    if (e?.source === "credit") {
      const bought2 = expenses.get(e.credit?.expenseId ?? "");
      const p = bought2 ? paperOf(bought2) : void 0;
      const what = p?.lines.length ? p.lines.map((l) => l.qty !== 1 ? `${l.name} × ${l.qty}` : l.name).join(", ") : p?.note;
      if (what) out.note = what;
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
    if (o.holder === "cash_box" && e) out.after = e.cashAfter;
    if (kind === "credit_buy") out.left = e?.leftFils ?? o.amountFils;
    if (e?.splitId) out.split = e.splitId;
    if (e?.salary) out.pay = { kind: e.salary.kind, month: e.salary.month };
    if (o.type === "customer_deposit") out.pre = 1;
    if (e?.source === "income" && e.category === "debt") {
      const jobs = (spread.get(e.id) ?? []).flatMap((p) => {
        const j = orders.get(p.orderId);
        return j ? [{ n: j.number, ...carOf(j.vehicleId).car ? { car: carOf(j.vehicleId).car } : {}, f: p.kind === "refund" ? -p.amountFils : p.amountFils }] : [];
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
  const flat = ops.filter((o) => o.holder === "cash_box");
  const lastCount = flat.map((o, i) => ({ o, i })).filter((x) => x.o.count).pop();
  const count = lastCount ? {
    d: lastCount.o.date,
    ...lastCount.o.time ? { t: lastCount.o.time } : {},
    actual: lastCount.o.count.actualFils,
    diff: lastCount.o.count.diffFils,
    ...lastCount.o.count.why ? { why: lastCount.o.count.why } : {},
    later: flat.length - 1 - lastCount.i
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
    const what = p.lines.length ? p.lines.map((l) => l.qty !== 1 ? `${l.name} × ${l.qty}` : l.name).join(", ") : p.note;
    const shop = shopBeside(c.expense, to);
    return { k: opKey("expense", c.expense.id), d: c.expense.date, f: c.expense.amountFils, left: c.leftFils, ...what ? { what } : {}, ...shop ? { shop: nameOf(shop) } : {} };
  };
  const owedTo = [
    ...creditors.map((c) => ({ id: c.key, who: nameOf(c.name), f: c.leftFils, items: c.credits.map((x) => bought(x, c)) })),
    ...loose.length ? [{ id: "loose", f: loose.reduce((s, c) => s + c.leftFils, 0), items: loose.map((x) => bought(x)) }] : []
  ];
  const list = debtors.map((d) => debtorRow(d, today, carOf)).sort((a, b) => (b.late ?? 0) - (a.late ?? 0) || b.f - a.f);
  const head = {
    v: 1,
    garage: calmName(settings.name ?? ""),
    owner: owner.decided ? owner.name : "",
    today,
    cash: { f: book.cash, ...count ? { count } : {} },
    months: [...months.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([m, s]) => ({ m, ...s, h: hashOf(JSON.stringify(byMonth[m])) })),
    cats,
    debts: { toUs: { f: list.reduce((s, d) => s + d.f, 0), list }, weOwe: { f: owedTo.reduce((s, c) => s + c.f, 0), list: owedTo } }
  };
  return { head, ops: byMonth };
}
function debtorRow(d, today, carOf) {
  const late = debtorLateDays(d, today);
  const jobRow = (j) => ({ n: j.order.number, ...carOf(j.vehicle.id), d: dubaiDate(j.since), f: j.dueFils });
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
var total = (ops) => ops.reduce((s, o) => s + o.f, 0);
function parts2(ops, key, name) {
  const by = /* @__PURE__ */ new Map();
  for (const o of ops) {
    const k = key(o);
    const p = by.get(k) ?? { key: k, name: name(o), f: 0, ops: [] };
    p.f += o.f;
    p.ops.push(o);
    by.set(k, p);
  }
  return [...by.values()].sort((a, b) => b.f - a.f || a.name.localeCompare(b.name));
}
var WAY_ORDER = ["cash", "card", "transfer", "cheque", "you", "credit"];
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
  const settled = (k, draft) => {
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
      else if (settled(op.k, draftOf(op))) {
        if (t) news.changed.push({ op, was: t.op });
        else news.fresh.push(op);
      }
    }
  }
  for (const t of told.values()) if (!live.has(t.k) && settled(t.k, "gone")) news.gone.push(t.op);
  const waits = [...waiting].filter(([k]) => live.has(k) && !told.has(k) && !news.fresh.some((o) => o.k === k));
  if (waits.length && news.fresh.length + waits.length > MANY && news.fresh.some((o) => (waiting.get(o.k)?.since ?? now) + MOST_MS > now)) news.fresh = [];
  for (const k of [...waiting.keys()]) if (!live.has(k) && !told.has(k)) waiting.delete(k);
  news.fresh.sort((a, b) => a.at.localeCompare(b.at) || a.k.localeCompare(b.k));
  return { news, next };
}
var join = (...x) => x.filter(Boolean).join(" · ");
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
var lines = (...x) => x.filter(Boolean).join("\n");
var comma = (...x) => x.filter(Boolean).join(", ");
var low = (s) => s.charAt(0).toLowerCase() + s.slice(1);
var paidOf = (g) => g.filter((o) => o.dir !== "none");
function under(g, cats, lang, today, now, how = false) {
  const w = wordsOf(lang);
  const o = g[0];
  const day = o.d !== today && fill(w.forDay, { day: dayText(o.d, lang, today) });
  const moved = g.filter((x) => x.after !== void 0).at(-1);
  const cash = moved && `${w.cashNow}: ${sum(now ?? moved.after)}`;
  if (o.kind === "count") return lines(o.count?.why && calm(o.count.why), day, cash);
  if (o.kind === "from_you" || o.kind === "to_you" || o.kind === "move" || o.kind === "fix") return lines(o.note && calm(o.note), day, cash);
  const title = titleOf(o, cats, lang);
  const kind = o.kind === "salary" || o.kind === "refund" || o.kind === "debt_paid" || o.kind === "customer" && (o.pre || o.paid) ? kindWord(o, lang) : "";
  const cat = catName(o, cats, lang);
  const car = o.job && [o.job.car, o.job.plate].filter(Boolean).join(" · ");
  const owe = g.find((x) => x.owe)?.owe;
  return lines(
    comma(
      title,
      o.who !== title && o.who,
      kind && kind !== title && low(kind),
      !how && o.kind === "customer" && !o.pre && o.inv && (o.inv.due > 0 ? fill(w.stillToPay, { sum: sum(o.inv.due) }) : w.paidFull),
      how && g.length === 1 && o.kind !== "credit_buy" && o.way !== "you" && w.by[o.way]
    ),
    // One purchase, several ways (v1.110: its part on credit — whom the garage owes, when another one paid for the shop).
    g.length > 1 && comma(splitText(g, lang), paidOf(g).length > 0 && owe && fill(w.owedTo, { who: owe })),
    o.kind === "debt_paid" && o.note && calm(o.note),
    car || (o.kind === "expense" || o.kind === "credit_buy") && cat !== title && cat,
    // v1.110: another one paid for the shop — whom the garage owes.
    o.kind === "credit_buy" && !paidOf(g).length && comma(w.notPaid, owe && fill(w.owedTo, { who: owe })),
    day,
    cash
  );
}
function did(g, lang) {
  const paid = paidOf(g);
  const of = paid.length ? paid : g;
  return didWord(of.some((o) => o.way !== of[0].way) ? { ...of[0], way: "cash" } : of[0], lang, total(of));
}
function headline(g, lang) {
  const paid = paidOf(g);
  const of = paid.length ? paid : g;
  const ways = new Set(of.map((o) => o.way));
  const way = of[0].way;
  const how = ways.size === 1 && way !== "you" && way !== "credit" && of[0].kind !== "count" && of[0].kind !== "move" && of[0].kind !== "fix" && wordsOf(lang).by[way];
  return comma(did(g, lang), how);
}
var tagOf = (g) => g.length > 1 ? g[0].split : g[0].k;
function messagesOf(news, head, lang) {
  const w = wordsOf(lang);
  const cash = head.cash.f;
  const inCash = (list) => list.some((o) => o.after !== void 0) && `${w.cashNow}: ${sum(cash)}`;
  const moved = (list) => join(total(list.filter(cameIn)) > 0 && `${w.in} ${sum(total(list.filter(cameIn)))}`, total(list.filter(wentOut)) > 0 && `${w.out} ${sum(total(list.filter(wentOut)))}`);
  const out = [];
  const fresh = together(news.fresh);
  if (fresh.length > MANY)
    out.push({
      title: fill(w.many, { n: fresh.length }),
      body: lines(moved(news.fresh), ...fresh.slice(-3).map((g) => join(headline(g, lang), g[0].kind !== "count" && titleOf(g[0], head.cats, lang))), fill(w.more, { n: fresh.length - 3 }), inCash(news.fresh)),
      tag: `many:${news.fresh.at(-1).k}`
    });
  else for (const g of fresh) out.push({ title: headline(g, lang), body: under(g, head.cats, lang, head.today, cash), tag: g[0].split ?? g[0].k, open: g[0].k });
  const before = new Map(news.changed.map((x) => [x.op.k, x.was]));
  const changed = together(news.changed.map((x) => x.op));
  const gone = together(news.gone);
  const flood = changed.length + gone.length > MANY;
  if (flood && changed.length > 1)
    out.push({
      title: `${w.corrected}: ${fill(w.many, { n: changed.length })}`,
      body: lines(...changed.slice(-3).map((g) => join(g[0].count ? didWord(g[0], lang) : `${sum(total(g))} AED`, g[0].kind !== "count" && titleOf(g[0], head.cats, lang))), changed.length > 3 && fill(w.more, { n: changed.length - 3 }), inCash(changed.flat())),
      tag: `many:${changed.at(-1)[0].k}`
    });
  else
    for (const g of changed) {
      const [op] = g;
      const was = g.map((o) => before.get(o.k));
      const tag = tagOf(g);
      if (op.count) {
        out.push({ title: didWord(op, lang), body: lines(`${w.corrected}, ${fill(w.was, { what: countWord(was[0].count, lang).toLowerCase() })}`, under(g, head.cats, lang, head.today, cash)), tag, open: op.k });
        continue;
      }
      const other = join(was[0].way !== op.way && wayWord(was[0], lang), was[0].d !== op.d && dayText(was[0].d, lang, head.today));
      out.push({
        title: comma(`${w.corrected}: ${low(did(g, lang))}`, total(was) !== total(g) && fill(w.was, { what: sum(total(was)) })),
        body: lines(under(g, head.cats, lang, head.today, cash, true), other && fill(w.was, { what: other })),
        tag,
        open: op.k
      });
    }
  if (flood && gone.length > 1)
    out.push({ title: `${w.cancelled}: ${fill(w.many, { n: gone.length })}`, body: lines(moved(news.gone), w.notCountedAll, inCash(news.gone)), tag: `many:${gone.at(-1)[0].k}` });
  else
    for (const g of gone) {
      const [op] = g;
      out.push({
        title: `${w.cancelled}: ${op.count ? `${low(w.kind.count)}, ${sum(op.count.actual)} AED` : low(did(g, lang))}`,
        body: lines(under(g, head.cats, lang, head.today, cash, true), !op.count && w.notCounted),
        tag: tagOf(g)
      });
    }
  return out;
}
function dayMessage(feed, day, lang, since) {
  const w = wordsOf(lang);
  const ops = (feed.ops[day.slice(0, 7)] ?? []).filter((o) => o.d === day);
  const late = since ? Object.values(feed.ops).flatMap((l) => l.filter((o) => o.d < day && o.at > since)) : [];
  if (!ops.length && !late.length) return void 0;
  const said = (list) => {
    const i = total(list.filter(cameIn));
    const o = total(list.filter(wentOut));
    return comma(i > 0 && fill(w.dayIn, { sum: sum(i) }), o > 0 && fill(w.dayOut, { sum: sum(o) }));
  };
  const also = said(late) && fill(w.dayAlso, { what: said(late) });
  const both = [...late.sort((a, b) => a.at.localeCompare(b.at)), ...ops];
  const count = both.filter((o) => o.count).pop()?.count;
  const own = (k) => total(both.filter((o) => o.kind === k));
  const name = dayHead(day, lang, feed.head.today);
  const what = said(ops);
  return {
    title: what ? fill(w.dayIs, { day: name, what }) : ops.length ? name : also || name,
    body: lines(
      ops.length > 0 && also,
      ...["from_you", "to_you"].map((k) => own(k) > 0 && fill(k === "from_you" ? w.did.fromYou : w.did.toYou, { sum: sum(own(k)) })),
      `${w.cashNow}: ${sum(feed.head.cash.f)}`,
      count && didWord({ kind: "count", dir: "none", way: "cash", f: 0, count }, lang)
    ),
    tag: `day:${day}`,
    open: `day:${day}`
  };
}
export {
  OWNER_TABLES,
  boxNow,
  dayMessage,
  dubaiDate,
  dubaiTime,
  factsOf,
  hashOf,
  isPaperSlot,
  messagesOf,
  ownerFeed,
  wasOf,
  whatIsNew,
  wordsOf
};
