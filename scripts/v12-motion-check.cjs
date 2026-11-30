const assert = require('node:assert/strict');
const { serve, launch, IPHONE, NOON } = require('./harness.cjs');

(async () => {
  const server = await serve(0), browser = await launch();
  try {
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const page = await browser.newPage({ ...IPHONE, reducedMotion });
      await page.clock.install({ time: new Date(NOON) });
      await page.goto('http://127.0.0.1:' + server.address().port);
      await page.locator('#water12').click();
      await page.locator('#water12-value').getByText(/0.5/).waitFor();
      const reduced = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
      assert.equal(reduced, reducedMotion === 'reduce');
      if (reduced) assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
      await page.locator('#undo-toast button').click();
      assert.match(await page.locator('#water12-value').textContent(), /^0\s*\//);
      await page.close();
    }
    console.log('PASS water feedback and Undo with standard and reduced motion.');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
