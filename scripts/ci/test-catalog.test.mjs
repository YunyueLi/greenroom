import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, relative } from 'node:path';
import { flags, planChanges } from './scope.mjs';
import { isTestScript, testGroups, testCatalog, validateTestInventory } from './test-catalog.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
const paths = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', 'scripts'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);

test('every checked-in and newly added test script has an explicit classification', () => {
  validateTestInventory(paths);
  assert.ok(paths.filter(isTestScript).length > 100, 'inventory must inspect the real repository');
  assert.throws(() => validateTestInventory([...paths, 'scripts/check-forgotten.mjs']), /Unclassified test/);
});

test('classification has valid gates, execution evidence and no deployment side effects', () => {
  for (const [group, entry] of Object.entries(testGroups)) {
    assert.ok(['automatic', 'local', 'release'].includes(entry.execution), group);
    assert.ok(entry.note && entry.files.length && entry.checks.length, group);
    for (const flag of entry.checks) assert.ok(flags.includes(flag) && !flag.startsWith('deploy_'), `${group}: ${flag}`);
    for (const path of entry.files) {
      assert.ok(isTestScript(path), path);
      const plan = planChanges([path]);
      assert.equal(plan.deploy_pages, false, path);
      assert.equal(plan.deploy_worker, false, path);
      assert.ok(!(plan.pdf && plan.worker), `${path} should not silently select all domains`);
      assert.deepEqual(plan.localChecks, entry.execution === 'automatic' ? [] : [path], path);
    }
  }
});

test('automatic entries are actually invoked by their advertised suite or its helpers', () => {
  const read = path => readFileSync(resolve(root, path), 'utf8');
  const app = JSON.parse(read('app-v2/package.json')).scripts;
  const pkg = JSON.parse(read('package.json')).scripts;
  const sources = {
    build: [app.predev, app.prebuild, app.build, app.postbuild, read('scripts/build-pages.sh')].join('\n'),
    unit: [pkg['test:unit'], read('scripts/check-job-city-browser.mjs'), read('scripts/run-check-tools.mjs')].join('\n'),
    pdf: [app['check:resume:pdf'], app['check:resume:pdf-fonts'], read('scripts/check-pdf-links.mjs'), read('.github/workflows/ci.yml')].join('\n'),
    ui: read('.github/workflows/ci.yml') + app['check:ui'] + app['check:ui:a11y'],
    worker: read('.github/workflows/ci.yml'),
  };
  for (const [path, entry] of testCatalog) {
    if (entry.execution !== 'automatic') continue;
    const filename = path.split('/').at(-1);
    assert.ok(entry.checks.some(flag => sources[flag]?.includes(filename)), `${path}: no automatic invocation in ${entry.checks}`);
  }
});

test('PDF rendering does not import paths exempted for sidebar or catalogue', () => {
  const visited = new Set();
  function visit(path) {
    if (visited.has(path)) return;
    visited.add(path);
    assert.doesNotMatch(relative(root, path), /^app-v2\/src\/(components\/shell\/|dev\/|styles\/shell\.css$)/);
    if (!/\.(tsx?|jsx?|css)$/.test(path)) return;
    const source = readFileSync(path, 'utf8');
    for (const match of source.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)["'](\.[^"']+)["']/g)) {
      const base = resolve(dirname(path), match[1]);
      const dependency = ['', '.ts', '.tsx', '.js', '.jsx', '.css', '/index.ts', '/index.tsx'].map(ext => base + ext).find(file => existsSync(file));
      assert.ok(dependency, `unresolved render dependency ${match[1]} in ${path}`);
      visit(dependency);
    }
  }
  visit(resolve(root, 'app-v2/src/components/ResumeSheet.tsx'));
  visit(resolve(root, 'app-v2/src/lib/resume-pdf.ts'));
  assert.ok(visited.size > 10);
});
