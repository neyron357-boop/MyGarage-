/* What a mechanic taps on his page (v1.133, src/mechanic): shared by the scenarios. */
exports.pin = async (p, digits) => {
  for (let turn = 0; turn < 2; turn++) {
    if (!(await p.locator('[data-key]').count())) return;
    for (const d of digits) await p.locator(`[data-key="${d}"]`).click();
    await p.locator('[data-pin="ok"]').click();
    await p.waitForTimeout(500);
  }
};
/** The seal: the rear one, then «I confirm». */
exports.rear = async (p) => {
  const card = p.locator('[data-part]', { hasText: 'MAIN SEAL' }).first();
  await card.locator('.opt', { hasText: 'REAR' }).first().click();
  await card.locator('[data-do="confirm"]').click();
  await p.waitForTimeout(400);
  await p.locator('.sheet, [role="dialog"]').last().locator('.btn.main').first().click();
};
