const assert = require('node:assert/strict');
const { serve, launch, saved, watch, IPHONE } = require('./harness.cjs');

(async () => {
  const server = await serve(0), browser = await launch();
  try {
    const page = await browser.newPage({ ...IPHONE, viewport: { width: 375, height: 667 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    const errors = watch(page);
    await page.goto('http://127.0.0.1:' + server.address().port);
    assert.equal(await page.locator('#goto12-list li').count(), 0);
    await page.locator('#goto12-add').click();
    await page.locator('#goto-edit-name').fill('Synthetic oatmeal');
    await page.locator('#goto-edit-kcal').fill('280');
    await page.locator('#goto-edit-p').fill('14');
    await page.locator('#goto-edit-save').click();
    const row = page.locator('#goto12-list [data-goto]');
    assert.equal(await row.getAttribute('aria-pressed'), 'false');
    await page.reload();
    await row.click();
    assert.equal(await row.getAttribute('aria-pressed'), 'true');
    const [entry] = (await saved(page)).entries;
    assert.deepEqual([entry.name, entry.kcal, entry.protein], ['Synthetic oatmeal', 280, 14]);
    await page.locator('#undo-toast button').click();
    assert.deepEqual((await saved(page)).entries, []);
    assert.equal(await row.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.deepEqual(errors, []);
    console.log('PASS empty go-to list, adding and persisting a go-to, logging it and undoing the log.');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
