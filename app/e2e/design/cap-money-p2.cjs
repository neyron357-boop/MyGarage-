/* An operation's sheet; the cash; the expenses and the shops' papers. */
const { start, tag, TABS, HEAD, TOP, F } = require('./cap-money.cjs');
const L = F + 'LedgerTab.tsx';
module.exports = {
  /** The sheets of the book's operations. */
  async op(b) {
    const { p, h } = await start(b);
    const G = 'Операция';
    const row = async (re, tab = '#/money') => {
      await p.close();
      await p.go('#/', 450);
      await p.go(tab, 1100);
      const r = p.page.locator(`${TOP} .list-row`).filter({ hasText: re }).first();
      for (let i = 0; i < 8 && !(await r.count()); i++) { await p.scrollBy('end'); await p.wait(350); }
      await r.scrollIntoViewIfNeeded();
      await p.wait(250);
      await r.click();
      await p.sheet().waitFor();
      // the files of «Поделиться» are made anew when the sheet has read all: calm for 2.5 s
      for (let i = 0, calm = 0; i < 100 && calm < 5; i++) { await p.wait(500); calm = (await p.page.evaluate(() => { const x = document.querySelector('.mantine-Modal-content [data-share-entry]'); return !!x && !x.hasAttribute('data-loading'); })) ? calm + 1 : 0; }
    };
    const S = [['[data-share-entry]', 'phone-wa-confirm'], ['[data-payment-receipt]', 'phone-pdf'], ['[data-debt-receipt]', 'phone-pdf'], ['[data-boss-send]', 'phone-wa-confirm'], ['[data-link-job]', 'phone-job'], ['[data-pay-credit]', 'phone-money-credit-pay'], ['[data-link-find]', 'phone-money-link']];
    await h.take('phone-money-op-expense', 'Расход с чеком', G, async () => { await row(/RADIATOR X-TRAIL/); return { h: 1700, links: S, code: `${L}, ${F}PaperLines.tsx, ${F}BossSend.tsx` }; });
    await h.take('phone-money-op-payment', 'Оплата заказа', G, async () => { await row(/Оплата заказа.*55207/s); return { h: 1000, links: S, code: L }; });
    await h.take('phone-money-op-debt', 'Оплата долга', G, async () => { await row(/Оплата долга.*Blue Palm/s); return { h: 1200, links: S, code: L }; });
    await h.take('phone-money-op-credit', 'Покупка в кредит', G, async () => { await row(/осталось 403/); return { h: 1900, links: S, code: `${L}, ${F}ExpenseSeller.tsx, ${F}OwedTo.tsx` }; });
    await h.take('phone-money-op-lender', 'Долг человеку возвращён', G, async () => { await row(/Bilal Aslam/); return { h: 1300, links: S, code: `${L}, ${F}PaidSign.tsx` }; });
    await h.take('phone-money-op-sum', 'Поправить сумму', G, async () => {
      await row(/Вода и чай/);
      await p.sheet().locator('.price-tap, .amount-cell').first().click();
      await p.wait(800);
      return { h: 1180, code: L };
    });
    await p.close();
    await p.page.close();
  },
  /** «Касса»: what must be in the box, the count, money put in and taken. */
  async cash(b) {
    const { p, h } = await start(b);
    const G = 'Касса';
    const code = F + 'MoneyPage.tsx';
    await p.go('#/money?tab=cash', 1500);
    const K = [...TABS, ...HEAD, ['[data-cash-other]', 'phone-money-cash-close'], ['[data-cash-move]', 'phone-money-cash-move'], ['[data-day-report-open]', 'phone-money-day-report'], ['.list-row', 'phone-money-op-expense']];
    await h.take('phone-money-cash', 'Касса', G, async () => ({ fit: true, links: K, code }));
    await h.take('phone-money-cash-close', 'Закрыть день · сошлось', G, async () => {
      await p.sel('[data-cash-other]').first().click();
      await p.page.locator('[data-cash-close]').waitFor();
      const s = await p.page.evaluate(async () => (await (await import('/src/services/money.ts')).cashState()).expected);
      p.should = s;
      await p.page.locator('[data-cash-ask]:visible input').first().fill((s / 100).toFixed(2));
      await p.wait(700);
      return { links: [['[data-cash-close]', 'phone-money-cash']], code };
    });
    await h.take('phone-money-cash-short', 'Закрыть день · не хватает', G, async () => {
      await p.page.locator('[data-cash-ask]:visible input').first().fill(((p.should - 2500) / 100).toFixed(2));
      await p.page.locator('[data-cash-close]').click();
      await p.page.locator('[data-diff-reasons] .chip').first().click();
      await p.wait(700);
      return { links: [['[data-cash-close]', 'phone-money-cash']], code };
    });
    await p.go('#/', 500);
    await p.close();
    await p.go('#/money?tab=cash', 1100);
    await h.take('phone-money-cash-move', 'Внести / изъять', G, async () => {
      await p.sel('[data-cash-move]').first().click();
      await p.page.locator('[data-cash-reasons]').waitFor();
      await p.page.locator('[data-cash-dir="out"]').click();
      await p.page.locator('[data-cash-reasons] .chip').first().click();
      await h.sum(1500);
      await p.sheet().getByLabel('Комментарий').last().fill('Omar').catch(() => 0);
      await p.wait(500);
      return { links: [['[data-cash-move-save]', 'phone-money-cash']], code };
    });
    await p.page.close();
  },
  /** «Расходы» and the suppliers' papers. */
  async papers(b) {
    const { p, h, ids } = await start(b);
    const G = 'Расходы и инвойсы поставщиков';
    await p.go('#/money?tab=expenses', 1600);
    await tag(p, { 'Добавить расход': 'add' });
    await h.take('phone-money-expenses', 'Расходы', G, async () => ({ fit: true, max: 2100, links: [...TABS, ...HEAD, ['[data-mg="add"]', 'phone-money-out'], ['[data-open-papers]', 'phone-money-papers'], ['.list-row', 'phone-money-op-expense']], code: F + 'MoneyPage.tsx' }));
    const code = F + 'Papers.tsx';
    const K = [['.back-btn, [data-back]', 'phone-money-expenses'], ['[data-papers-camera]', 'phone-camera-receipt'], ['.list-row', 'phone-money-paper']];
    await p.go('#/money/papers', 1500);
    await h.take('phone-money-papers', 'Инвойсы поставщиков', G, async () => ({ fit: true, links: [...K, ['.search-field', 'phone-money-papers-find']], code }));
    await h.take('phone-money-papers-find', 'Найти инвойс по детали', G, async () => {
      await p.sel('input').filter({ visible: true }).last().fill('brake');
      await p.wait(1300);
      return { links: [['.list-row, .invoice-hit', 'phone-money-paper-photo'], K[0]], code: `${code}, ${F}InvoiceSearch.tsx` };
    });
    await p.go(`#/money/papers?open=${ids.paper}`, 1500);
    await h.take('phone-money-paper', 'Инвойс поставщика', G, async () => {
      await p.page.locator('[data-paper-sheet]').waitFor();
      await p.wait(700);
      return { h: 1230, links: [['.papers-photo', 'phone-money-paper-photo'], ['[data-paper-seller]', 'phone-money-paper-seller'], ['[data-paper-expense]', 'phone-money-op-expense'], ['[data-paper-remove]', 'phone-money-papers']], code };
    });
    await h.take('phone-money-paper-photo', 'Фото инвойса', G, async () => {
      await p.page.locator('.papers-photo').click();
      await p.wait(1600);
      return { code: 'src/ui/PaperImage.tsx' };
    });
    await p.page.locator('.viewer .viewer-top button').first().click();
    await p.page.locator('.viewer').waitFor({ state: 'detached', timeout: 6000 }).catch(() => 0);
    await p.wait(700);
    await p.close();
    await p.go('#/money/papers', 900);
    await p.go(`#/money/papers?open=${ids.look}`, 1500);
    await h.take('phone-money-paper-look', 'Инвойс: проверить', G, async () => {
      await p.page.locator('[data-paper-doubts]').waitFor();
      await p.wait(600);
      return { h: 1230, links: [['[data-paper-seller]', 'phone-money-paper-seller'], ['[data-paper-settle]', 'phone-money-papers']], code };
    });
    await h.take('phone-money-paper-seller', 'Чей инвойс', G, async () => {
      await p.page.locator('[data-paper-seller]').click();
      await p.wait(1000);
      return { links: [['.mantine-Modal-content .list-row', 'phone-money-paper']], code: `${code}, src/features/suppliers/SupplierPicker.tsx` };
    });
    await p.close();
    await h.take('phone-money-papers-empty', 'Инвойсов ещё нет', G, async () => {
      await p.page.evaluate(async () => { const { db } = await import('/src/db/db.ts'); const { muteLocalWrites } = await import('/src/db/syncHooks.ts'); await muteLocalWrites(() => db.papers.clear()); });
      await p.go('#/money', 500);
      await p.go('#/money/papers', 1300);
      return { links: K, code };
    });
    await p.page.close();
  },
};
