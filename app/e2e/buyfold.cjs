/*
 * v1.159 (№33 «Как в банке»): «Магазины», «Забрать», «Оплата» of the sheet «Заказать» are rows that open in place — what the chips and the
 * parts stand in is opened first, as a hand does it. `name` — shops | when | pay; `press` — the script's own tap or click.
 */
exports.unfoldBuy = async (sheet, name, press = (l) => l.click()) => {
  const set = sheet.locator(`[data-buy-set="${name}"]`);
  if ((await set.getAttribute('data-open')) !== null) return;
  await press(set.locator('.buy-set-line'));
  await sheet.page().waitForTimeout(500);
};
