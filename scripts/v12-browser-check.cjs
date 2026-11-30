const assert = require('node:assert/strict');
const { serve, launch, saved, watch, IPHONE, NOON } = require('./harness.cjs');

(async () => {
  const server = await serve(0), browser = await launch();
  try {
    const page = await browser.newPage({ ...IPHONE, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    const errors = watch(page);
    await page.clock.install({ time: new Date(NOON) });
    await page.goto('http://127.0.0.1:' + server.address().port);
    assert.equal(await page.locator('#journey-day').textContent(), 'Day 1');
    assert.equal(await page.locator('#day-title').textContent(), 'Today');
    assert.equal(await page.locator('#week button').count(), 7);
    await page.locator('#week [data-day="2026-11-23"]').click();
    assert.equal(await page.locator('#day-title').textContent(), 'Yesterday');
    await page.locator('#return-today').click();
    assert.equal(await page.locator('#day-title').textContent(), 'Today');
    await page.locator('#open-settings').click();
    await page.locator('#daily-target').fill('2150');
    await page.locator('#protein-goal').fill('160');
    await page.locator('#settings-form button').click();
    assert.equal((await saved(page)).target, 2150);
    await page.locator('#undo-toast button').click();
    assert.equal((await saved(page)).target, 2000);
    await page.locator('#undo-toast button').click();
    await page.locator('#close-settings').click();
    assert.equal(await page.locator('#remaining').innerText(), '2,150');
    assert.equal(await page.locator('#protein-left').innerText(), '160');
    await page.locator('#left-line').click();
    assert.equal(await page.locator('#remaining').innerText(), '0');
    await page.locator('[data-view="training"]').click();
    assert.match(await page.locator('#training').innerText(), /Pull/);
    await page.locator('[data-view="history"]').click();
    assert.ok(await page.locator('#history canvas').count());
    assert.deepEqual(errors, []);
    console.log('PASS calendar navigation, editable goals with Undo and Redo, calorie display, Gym and Progress.');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
