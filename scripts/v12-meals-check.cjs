const assert = require('node:assert/strict');
const { serve, launch, saved, watch, IPHONE, NOON } = require('./harness.cjs');

(async () => {
  const server = await serve(0), browser = await launch();
  try {
    const page = await browser.newPage({ ...IPHONE, reducedMotion: 'reduce' });
    const errors = watch(page);
    await page.clock.install({ time: new Date(NOON) });
    await page.goto('http://127.0.0.1:' + server.address().port);
    const openLunch = () => page.locator('#after-now [data-custom=L]').click();
    await openLunch();
    assert.equal(await page.locator('#builder-title').textContent(), 'Custom lunch');
    assert.ok(await page.locator('#builder-log').isDisabled());
    await page.locator('#builder-chips [data-food=eggs]').click();
    await page.locator('#builder-close, #builder-sheet [data-close=builder-sheet]').first().click();
    await page.reload();
    await openLunch();
    assert.equal(await page.locator('#builder-items [data-item=eggs]').count(), 1);
    await page.locator('#builder-log').click();
    const journal = await saved(page);
    assert.equal(journal.questsV5['2026-11-24'].picks.L, 'C');
    assert.deepEqual(journal.entries.map(e => [e.name, e.kcal, e.planSlot]), [['Eggs', 144, 'L']]);
    await page.locator('#undo-toast button').click();
    assert.deepEqual((await saved(page)).entries, []);
    assert.deepEqual(errors, []);
    console.log('PASS custom lunch, persisted builder draft, meal logging, and Undo.');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
