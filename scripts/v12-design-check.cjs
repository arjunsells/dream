const assert = require('node:assert/strict');
const { serve, launch, IPHONE } = require('./harness.cjs');

(async () => {
  const server = await serve(0), browser = await launch();
  try {
    for (const [width, height] of [[375, 667], [393, 852], [430, 932]]) {
      for (const colorScheme of ['light', 'dark']) {
        const page = await browser.newPage({ ...IPHONE, viewport: { width, height }, colorScheme, reducedMotion: 'reduce' });
        await page.goto('http://127.0.0.1:' + server.address().port);
        await page.evaluate(() => document.fonts.ready);
        const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
        const brand = await page.evaluate(() => {
          const style = element => getComputedStyle(document.querySelector(element));
          return {
            background: style('body').backgroundColor,
            tab: style('.ch-tab[aria-current="page"]').color,
            scheme: style('html').colorScheme,
            heading: style('#journey-day').fontFamily,
            logo: document.querySelector('#today .dream-wordmark').naturalWidth
          };
        });
        assert.deepEqual(brand, {
          background: 'rgb(6, 6, 6)', tab: 'rgb(252, 228, 36)', scheme: 'dark',
          heading: '"Bebas Neue", sans-serif', logo: 729
        });
        assert.equal(await overflow(), false);
        await page.locator('#open-settings').click();
        const primary = await page.locator('#settings-form button').evaluate(button => {
          const { color, backgroundColor, fontFamily } = getComputedStyle(button);
          return { color, backgroundColor, fontFamily };
        });
        assert.deepEqual(primary, { color: 'rgb(6, 6, 6)', backgroundColor: 'rgb(252, 228, 36)', fontFamily: 'Syne, sans-serif' });
        assert.equal(await overflow(), false);
        await page.close();
      }
    }
    console.log('PASS Dream palette, fonts, wordmark and narrow layouts under both system themes.');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
