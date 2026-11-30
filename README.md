# Dream

Dream is a Dreamnalot-branded food and workout journal. Add food manually, build meals, or look up foods and barcodes with Open Food Facts. Add your own go-to meals and edit your daily targets in Settings.

Serve this directory over HTTPS or localhost. For GitHub Pages, serve it from the root of the dream project. In Safari, use Share → Add to Home Screen. The app shell and manual logging work offline after the first online visit.

## Photo estimates

Photo estimates start off. In Settings → AI estimates → Advanced, enter your own proxy URL and optional access token, or supply your own OpenAI key. The app posts JSON to /estimate on a bare proxy URL, or to the path you supply. It sends image, text, hint and metric units, and includes X-Dream-Token if configured. The response supplies name, kcal, protein_g, carbs_g and fat_g with optional grams, confidence and items. The proxy must allow requests from the app's origin.

The journal and AI settings stay in this browser. Export and import the journal from Settings. Backups exclude the AI settings and stored photos.

## Tests

Install Playwright and set PLAYWRIGHT_MODULE to its module path if needed. Set BROWSER_EXECUTABLE to override the default Edge path. Run node scripts/run-all.cjs.
