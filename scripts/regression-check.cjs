const assert = require('node:assert/strict');
const { serve, launch, saved, IPHONE } = require('./harness.cjs');

(async () => {
  const server = await serve(0), browser = await launch();
  try {
    const page = await browser.newPage({ ...IPHONE, reducedMotion: 'reduce' });
    const origin = 'http://127.0.0.1:' + server.address().port;
    const journal = {
      schemaVersion: 5, target: 2100, proteinGoal: 145, entries: [
        { id: 'synthetic-soup', day: '2026-11-24', name: 'Synthetic soup', kcal: 300, protein: 15 }
      ], extension: { preserve: true }
    };
    await page.goto(origin);
    await page.evaluate(value => localStorage.setItem('dream:journal', value), JSON.stringify(journal));
    await page.reload();
    assert.equal(await page.evaluate(() => localStorage.getItem('dream:journal-backup')), JSON.stringify(journal));
    assert.deepEqual((await saved(page)).entries, journal.entries);
    assert.deepEqual((await saved(page)).extension, journal.extension);
    await page.evaluate(() => localStorage.setItem('dream:journal', '{invalid'));
    await page.reload();
    assert.match(await page.locator('#message').textContent(), /could not be read/i);
    await page.locator('#water12').click();
    assert.equal(await page.evaluate(() => localStorage.getItem('dream:journal')), '{invalid');
    console.log('PASS Dream journal compatibility and protection of unreadable data.');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
