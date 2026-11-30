const assert = require('node:assert/strict');
const { serve, launch, watch, saved, IPHONE, NOON } = require('./harness.cjs');

(async () => {
  const server = await serve(0), browser = await launch();
  try {
    const page = await browser.newPage({ ...IPHONE, reducedMotion: 'reduce' });
    const errors = watch(page);
    await page.clock.install({ time: new Date(NOON) });
    await page.goto('http://127.0.0.1:' + server.address().port);
    const toast = page.locator('#undo-toast button');
    const reversible = async action => {
      const before = await saved(page);
      await action();
      const after = await saved(page);
      assert.notDeepEqual(after, before);
      await toast.click();
      assert.deepEqual(await saved(page), before);
      await toast.click();
      assert.deepEqual(await saved(page), after);
    };
    await reversible(() => page.locator('#water12').click());
    await page.locator('#open-settings').click();
    await reversible(async () => {
      const weight = page.locator('#local-weight');
      await weight.fill('75');
      await weight.dispatchEvent('change');
    });
    await page.locator('#close-settings').click();
    await reversible(async () => {
      await page.locator('#open-camera').click();
      await page.locator('#n12-name').fill('Synthetic dinner');
      await page.locator('#n12-kcal').fill('490');
      await page.locator('#n12-done').click();
    });
    assert.equal((await saved(page)).entries[0].name, 'Synthetic dinner');
    assert.deepEqual(errors, []);
    console.log('PASS exact journal Undo and Redo for water, a weigh-in, and manual food.');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
