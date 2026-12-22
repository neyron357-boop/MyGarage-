/*
 * v1.108: on a phone a job's car and its customer are a tab of its own — «Машина» (`car`), beside the lines («Заказ», `main`), the
 * history (`notes`) and the expenses. The scenarios that tap the car's papers open it first; on a PC the car stands beside the
 * lines — nothing to open (nor in a build from before the tab).
 */
exports.openJobTab = async (page, tab) => {
  await page.locator('.screen[data-role="top"] .job-tabs, .desk-shell .job-tabs').first().waitFor({ timeout: 30000 });
  const it = page.locator(`.screen[data-role="top"] .job-tabs [role="tab"][data-tab="${tab}"]`).first();
  if (!(await it.count()) || (await it.getAttribute('aria-selected')) === 'true') return;
  await it.click();
  // the page slides in: a tap on it at once would be the slide's
  await page.waitForTimeout(600);
};
