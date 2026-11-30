const { spawnSync } = require('node:child_process');
const path = require('node:path');

const suites = [
  'check', 'v12-secret-scan', 'dream-isolation-check', 'scan-check', 'quest-check', 'food-check',
  'browser-check', 'regression-check', 'v12-meals-check', 'v12-undo-check', 'v12-design-check', 'v12-browser-check', 'v12-workout-check', 'v12-planned-check', 'v12-goto-check',
  'v12-ai-check', 'v12-scan-check', 'v12-retry-check', 'v12-sheet-resume-check',
  'v12-sheet-lifecycle-check', 'v12-builder-height-check', 'v12-offline-check', 'sw-update-check', 'v12-motion-check'
];
const failures = [];
for (const name of suites) {
  const result = spawnSync(process.execPath, [path.join(__dirname, name + '.cjs')], {
    cwd: path.resolve(__dirname, '..'), stdio: 'inherit'
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    console.error(`\n${name} failed (exit ${result.status}).`);
    failures.push(name);
  }
}
if (failures.length) {
  console.error('Failed suites: ' + failures.join(', '));
  process.exitCode = 1;
} else {
  console.log(`\nAll ${suites.length} suites passed.`);
}
