const assert = require('node:assert/strict');
const fs = require('node:fs');
const manifest = JSON.parse(fs.readFileSync('manifest.webmanifest', 'utf8'));
const shell = fs.readFileSync('sw.js', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const css = fs.readFileSync('theme12.css', 'utf8');

assert.equal(manifest.id, './?app=dream');
for (const key of ['name', 'short_name']) assert.equal(manifest[key], 'Dream');
for (const key of ['start_url', 'scope']) assert.equal(manifest[key], './');
for (const key of ['theme_color', 'background_color']) assert.equal(manifest[key], '#060606');
const assets = [...manifest.icons.map(icon => icon.src), './icons/apple-touch-icon.png', './icons/logo.png'];
for (const icon of manifest.icons) {
  const png = fs.readFileSync(icon.src);
  const [width, height] = icon.sizes.split('x').map(Number);
  assert.equal(png.readUInt32BE(16), width);
  assert.equal(png.readUInt32BE(20), height);
}
for (const match of css.matchAll(/url\("(\.\/fonts\/[^"]+\.woff2)"\)/g)) assets.push(match[1]);
for (const match of html.matchAll(/(?:href|src)="(\.\/[^"]+)"/g)) assets.push(match[1]);
for (const path of assets) {
  assert.ok(fs.existsSync(path), path);
  assert.ok(shell.includes("'" + path + "'"), 'offline: ' + path);
}
assert.match(html, /<title>Dream<\/title>/);
assert.match(html, /apple-mobile-web-app-title" content="Dream"/);
assert.match(html, /id="today"[\s\S]*?src="\.\/icons\/logo.png"/);
assert.match(html, /aria-label="About Dream"[^>]*><img[^>]*logo.png/);
assert.match(css, /color-scheme:\s*dark/);
assert.match(css, /--accent:#fce424/);
assert.equal(css.match(/font-display:\s*swap/g).length, 3);
console.log('PASS Dream manifest, icon dimensions, wordmarks, dark palette, and local offline assets.');
