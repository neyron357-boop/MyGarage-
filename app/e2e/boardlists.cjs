/*
 * The lists of a phone's board (v1.145, №10): the open one's name is the title, a tap on it — the menu of them all; «Архив» and the queue
 * are in «Ещё». Before it they were chips under the search. For the checks that go through them.
 */
const TOP = '.screen[data-role="top"]';
const title = (page) => page.locator(`${TOP} [data-board-lists]`);
const items = (page) => page.locator('.board-lists-menu [data-board-list]');

/** The menu open. */
async function openLists(page) {
  await title(page).first().click();
  await items(page).first().waitFor();
  await page.waitForTimeout(260);
}
async function closeLists(page) {
  await page.keyboard.press('Escape');
  await items(page).first().waitFor({ state: 'detached' });
}
/** A list picked: by its key ('all', 'me', 'client', 'supplier', 'mech', 'away', 'debts', `c:<id>`, 'archive') or by its words. */
async function pickList(page, key) {
  if (key === 'archive') return fromMore(page, 'archive');
  await openLists(page);
  await (typeof key === 'string' ? page.locator(`.board-lists-menu [data-board-list="${key}"]`) : items(page).filter({ hasText: key }).first()).click();
  await items(page).first().waitFor({ state: 'detached' });
}
/** «Очередь» ('queue') or «Архив» ('archive') — from «Ещё». */
async function fromMore(page, list) {
  await page.locator(`${TOP} [data-more]`).first().click();
  await page.locator(`${TOP} [data-route="/?list=${list}"]`).click();
  await page.waitForFunction(() => location.hash === '#/');
}
/** The lists' names in their order (with nothing of their counts). */
async function listNames(page) {
  await title(page).first().waitFor();
  await openLists(page);
  const names = await page.locator('.board-lists-menu .board-list-name').allInnerTexts();
  await closeLists(page);
  return names.map((x) => x.trim());
}

module.exports = { openLists, closeLists, pickList, fromMore, listNames };
