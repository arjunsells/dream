const assert = require('node:assert/strict');
const { serve, launch, saved, watch, CACHE } = require('./harness.cjs');

const foreignCache = 'rec-calories-shell-v12i';
const foreignLocal = {
  'rec-calories-v1': JSON.stringify({
    target: 9999,
    entries: [{ name: 'Foreign dinner' }],
    goto12: { items: [{ name: 'Foreign go-to' }] }
  }),
  'rec-calories-theme': 'light',
  'chad.aiProxyUrl': 'https://proxy.example/',
  'chad.aiProxyToken': 'synthetic-foreign-token',
  'chad.builder': JSON.stringify({ name: 'Foreign draft' })
};
const foreignSession = { 'rec-calories-reloaded': foreignCache };

(async () => {
  const server = await serve(0, { mount: '/dream/' });
  let browser;
  try {
    browser = await launch();
    const origin = 'http://127.0.0.1:' + server.address().port;
    const context = await browser.newContext({ reducedMotion: 'reduce', colorScheme: 'light' });
    const page = await context.newPage();
    const errors = watch(page);
    const requests = [];
    context.on('request', request => requests.push(request.url()));

    await page.goto(origin + '/storage-fixture');
    await page.evaluate(async ({ local, session, foreignCache }) => {
      for (const [key, value] of Object.entries(local)) localStorage.setItem(key, value);
      for (const [key, value] of Object.entries(session)) sessionStorage.setItem(key, value);
      const cache = await caches.open(foreignCache);
      await cache.put('/foreign-entry', new Response('keep this'));
      await caches.open('dream-obsolete');
    }, { local: foreignLocal, session: foreignSession, foreignCache });

    await page.goto(origin + '/dream/#ai=https%3A%2F%2Fproxy.example&k=synthetic-foreign-token');
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    assert.equal(await page.title(), 'Dream');
    const journal = await saved(page);
    assert.deepEqual(journal.entries, []);
    assert.equal(journal.target, 2000);
    assert.equal(journal.proteinGoal, 150);
    assert.equal(await page.locator('#remaining').innerText(), '2,000');
    assert.equal(await page.locator('#goto12-list li').count(), 0);
    assert.equal(await page.locator('#planned12').isVisible(), false);
    assert.doesNotMatch(await page.locator('#today').innerText(), /Foreign/);

    await page.locator('#open-settings').click();
    assert.equal(await page.locator('#ai-status-title').textContent(), 'Off');
    const storage = await page.evaluate(async foreignCache => ({
      local: Object.fromEntries(Object.entries(localStorage)),
      session: Object.fromEntries(Object.entries(sessionStorage)),
      scope: (await navigator.serviceWorker.ready).scope,
      caches: (await caches.keys()).sort(),
      foreignEntry: await (await caches.open(foreignCache)).match('/foreign-entry').then(r => r.text()),
      dbs: (await indexedDB.databases()).map(db => db.name)
    }), foreignCache);
    for (const [values, originals] of [[storage.local, foreignLocal], [storage.session, foreignSession]]) {
      for (const [key, value] of Object.entries(originals)) assert.equal(values[key], value, key);
      assert.ok(Object.keys(values).filter(key => !Object.hasOwn(originals, key)).every(key => key.startsWith('dream:')));
    }
    assert.equal(storage.scope, origin + '/dream/');
    assert.deepEqual(storage.caches, [CACHE, foreignCache].sort());
    assert.equal(storage.foreignEntry, 'keep this');
    assert.ok(storage.dbs.length && storage.dbs.every(db => db.startsWith('dream-')));
    assert.ok(requests.length > 0);
    for (const url of requests) {
      const parsed = new URL(url);
      assert.ok(parsed.origin === origin || (parsed.protocol === 'https:' && /^(?:[^.]+\.)?openfoodfacts\.org$/.test(parsed.hostname)), url);
    }
    assert.deepEqual(errors, []);
    console.log('PASS Dream isolation at /dream/: fresh journal and AI off, foreign storage and cache preserved, scoped worker, allowed requests only.');
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
