/* The entry sheet and an operation's own sheet. */
const { start, TABS, HEAD, TOP, F } = require('./cap-money.cjs');
const E = F + 'MoneyEntry.tsx';
const openOut = async (p) => { await p.sel('button').filter({ hasText: /^Расход$/ }).first().click(); await p.page.locator('[data-entry-save]').waitFor(); await p.wait(500); };
const openIn = async (p) => { await p.sel('button').filter({ hasText: /^Приход$/ }).first().click(); await p.page.locator('[data-entry-save]').waitFor(); await p.wait(500); };
const KINDS = [['.mantine-Modal-content .mantine-SegmentedControl-control:nth-of-type(1)', 'phone-money-in'], ['.mantine-Modal-content .mantine-SegmentedControl-control:nth-of-type(2)', 'phone-money-out']];
const OUT = [...KINDS, ['[data-way="credit"]', 'phone-money-credit'], ['[data-way="parts"]', 'phone-money-split'], ['[data-link-find]', 'phone-money-link'], ['[data-cat="debts"]', 'phone-money-out-debt'], ['[data-receipt-tile]', 'phone-camera-receipt'], ['[data-entry-save]', 'phone-money']];
/** Away from the sheet with what was typed. */
const away = async (p) => { for (let i = 0; i < 4 && (await p.page.locator('.mantine-Modal-content').count()); i++) { await p.page.keyboard.press('Escape'); await p.wait(400); const no = p.page.locator('.mantine-Modal-content button').filter({ hasText: /Не сохранять|Закрыть без|Удалить|Выйти/ }).last(); if (await no.count()) { await no.click().catch(() => 0); await p.wait(400); } } };

module.exports = {
  async entry(b) {
    const { p, h, ids } = await start(b);
    const G = 'Запись';
    const again = async () => { await away(p); await p.go('#/', 500); await p.go('#/money', 1000); };
    await p.go('#/money', 1400);
    await h.take('phone-money-out', 'Расход', G, async () => {
      await openOut(p);
      await h.sum(441);
      await h.note('Радиатор и патрубок');
      await p.page.locator('[data-cat="parts"]').click();
      await p.wait(500);
      return { h: 1290, links: OUT, code: E };
    });
    await h.take('phone-money-link', 'Для чего: найти машину', G, async () => {
      await p.sheet().locator('[data-link-find]').first().click();
      await p.page.locator('[data-car-finder]').waitFor();
      await p.wait(900);
      return { links: [['[data-car-finder] .list-row', 'phone-money-out-car']], code: F + 'LinkPicker.tsx' };
    });
    await h.take('phone-money-link-found', 'Для чего: по слову', G, async () => {
      await p.page.locator('.mantine-Modal-content input').last().fill('Patrol');
      await p.wait(900);
      return { links: [['[data-car-finder] .list-row', 'phone-money-out-car']], code: F + 'LinkPicker.tsx' };
    });
    await h.take('phone-money-out-car', 'Расход на заказ', G, async () => {
      await p.page.locator('[data-car-finder] .list-row, [data-car-finder] button').filter({ hasText: 'Patrol' }).first().click();
      await p.page.locator('[data-link-picked]').waitFor();
      await p.wait(700);
      return { h: 1240, links: OUT, code: `${E}, ${F}LinkPicker.tsx` };
    });
    await again();
    await h.take('phone-money-split', 'Расход частями', G, async () => {
      await openOut(p);
      await h.sum(903);
      await p.page.locator('[data-cat="parts"]').click();
      await p.page.locator('[data-way="parts"]').click();
      await p.page.locator('[data-split-rows]').waitFor();
      await p.wait(300);
      await p.page.locator('[data-split-rows] input').first().fill('500');
      await p.page.locator('[data-owed-shop] .chip').filter({ hasText: 'Al Quoz' }).first().click();
      await p.wait(500);
      return { h: 1540, links: OUT.filter((x) => !/split/.test(x[1])), code: E };
    });
    await again();
    await h.take('phone-money-credit', 'Расход в кредит', G, async () => {
      await openOut(p);
      await h.sum(504);
      await p.page.locator('[data-cat="parts"]').click();
      await p.page.locator('[data-way="credit"]').click();
      await p.page.locator('[data-owed-shop]').waitFor();
      await p.wait(400);
      await p.page.locator('[data-owed-shop] .chip').filter({ hasText: 'Sharjah Spares' }).first().click();
      await p.wait(600);
      return { h: 1400, links: [...OUT.filter((x) => !/credit/.test(x[1])), ['[data-owed-find]', 'phone-money-owed-find']], code: `${E}, ${F}OwedTo.tsx` };
    });
    await h.take('phone-money-owed-find', 'Кому должны · новый человек', G, async () => {
      await p.page.locator('[data-owed-find]').last().click();
      await p.wait(700);
      await p.sheet().locator('input').first().fill('Nabeel Ahmed');
      await p.sheet().locator('input').nth(1).fill('055 610 2284');
      await p.wait(700);
      return { links: [['.mantine-Modal-content:last-of-type .list-row', 'phone-money-credit']], code: F + 'OwedTo.tsx' };
    });
    await again();
    await h.take('phone-money-out-missing', 'Чего не хватает', G, async () => {
      await openOut(p);
      await h.sum(120);
      await p.page.locator('[data-cat="debts"]').click();
      await p.page.locator('[data-entry-save]').click();
      await p.page.locator('[data-entry-missing]').waitFor();
      await p.wait(400);
      return { h: 1180, links: OUT, code: E };
    });
    await again();
    await h.take('phone-money-out-debt', 'Возврат долга с подписью', G, async () => {
      await openOut(p);
      await h.sum(249);
      await p.page.locator('[data-cat="debts"]').click();
      await p.page.locator('[data-debt-out]').waitFor();
      await p.wait(500);
      await p.page.locator('[data-debt-out] .chip').filter({ hasText: 'Bilal' }).first().click();
      await p.page.locator('[data-debt-known]').waitFor();
      await p.wait(300);
      await p.page.locator('[data-paid-sign-open]').click();
      await p.page.locator('.sig-pad canvas').waitFor();
      await h.sign();
      return { h: 1330, links: KINDS, code: `${E}, ${F}PaidSign.tsx` };
    });
    await again();
    await h.take('phone-money-in', 'Приход', G, async () => {
      await openIn(p);
      await h.sum(350);
      await h.note('Старые диски 17"');
      await p.page.locator('[data-income="sales"]').click();
      await p.wait(400);
      return { h: 1080, links: [KINDS[1], ['[data-income="debt"]', 'phone-money-in-debt'], ['[data-income-add]', 'phone-money-in-category'], ['[data-link-find]', 'phone-money-link'], ['[data-entry-save]', 'phone-money']], code: E };
    });
    await h.take('phone-money-in-category', 'Новая категория прихода', G, async () => {
      await p.page.locator('[data-income-add]').click();
      await p.wait(600);
      await p.sheet().locator('input').first().fill('Мойка');
      await p.wait(400);
      return { code: E };
    });
    await again();
    await h.take('phone-money-in-debt', 'Приход: оплата долга', G, async () => {
      await openIn(p);
      await p.page.locator('[data-income="debt"]').click();
      await p.wait(700);
      const who = p.sheet().locator('[data-debtor]').filter({ hasText: 'Blue Palm' }).first();
      if (await who.count()) await who.click(); else await p.sheet().getByText('Blue Palm Rent a Car').first().click();
      await p.page.locator('[data-debt-month]').first().waitFor();
      await p.wait(700);
      await p.page.locator('[data-debt-month]').first().click();
      await p.wait(600);
      return { h: 1400, links: [KINDS[1], ['[data-entry-save]', 'phone-money-op-debt']], code: E };
    });
    await again();
    await h.take('phone-money-in-job', 'Приход: оплата заказа', G, async () => {
      await openIn(p);
      await p.sheet().locator('[data-link-find]').first().click();
      await p.page.locator('[data-car-finder]').waitFor();
      await p.page.locator('.mantine-Modal-content input').last().fill('Lexus RX');
      await p.wait(900);
      await p.page.locator('[data-car-finder] .list-row, [data-car-finder] button').filter({ hasText: 'RX' }).first().click();
      await p.page.locator('[data-entry-pays-job]').waitFor();
      await p.wait(600);
      return { h: 960, links: [KINDS[1], ['[data-entry-save]', 'phone-money']], code: E };
    });
    void ids;
    await away(p);
    await p.page.close();
  },
};
