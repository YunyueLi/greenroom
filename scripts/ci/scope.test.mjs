import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { flags, planChanges, pullRequestPaths } from './scope.mjs';

const selected = plan => flags.filter(key => plan[key]);
const cases = [
  ['workflow retention', ['.github/workflows/ci.yml'], []],
  ['routing implementation', ['scripts/ci/scope.mjs', '.github/actions/ci-plan/action.yml'], []],
  ['deployment configuration', ['.github/workflows/deploy-pages.yml'], []],
  ['engineering docs', ['AGENTS.md', 'docs/ci-policy.md', 'app-v2/README.md', 'scripts/README.md', 'prompts/README.md'], []],
  ['legal document', ['docs/legal/privacy.md'], ['build', 'deploy_pages']],
  ['published manual', ['docs/manual/credits.md'], ['build', 'deploy_pages']],
  ['PDF test timing', ['scripts/lib/check-resume-optical-alignment.mjs'], ['pdf']],
  ['PDF tests with workflow changes', ['.github/workflows/ci.yml', 'scripts/check-pdf-links.mjs'], ['pdf']],
  ['worker tests', ['worker/test/security/auth.test.js'], ['worker']],
  ['authentication docs', ['auth-worker/README.md'], []],
  ['authentication tests and migration tooling', ['auth-worker/tests/auth-security.test.mjs', 'auth-worker/scripts/cloud-restore.mjs'], ['worker']],
  ['authentication runtime', ['auth-worker/src/service.ts'], ['worker', 'deploy_worker']],
  ['authentication schema', ['auth-worker/migrations/0001.sql'], ['worker', 'deploy_worker']],
  ['worker module', ['worker/src/jobs/ranking.js'], ['worker', 'deploy_worker']],
  ['prompt contracts', ['prompts/tasks.json'], ['build', 'unit', 'worker', 'deploy_worker']],
  ['billing source shared by frontend', ['worker/src/commercialization/catalog.js'], flags],
  ['Worker authentication config', ['worker/src/config/schema.js'], flags],
  ['worker entrypoint contracts', ['worker/src/index.js'], flags],
  ['schema migration', ['worker/migrations/0011.sql'], flags],
  ['account and billing contract', ['app-v2/src/lib/credits.ts'], flags],
  ['resume renderer', ['app-v2/src/components/ResumeSheet.tsx'], ['build', 'unit', 'pdf', 'ui', 'deploy_pages']],
  ['route-local screen', ['app-v2/src/screens/Discover.tsx'], ['build', 'unit', 'ui', 'deploy_pages']],
  ['shared CSS', ['app-v2/src/styles/sheet.css'], ['build', 'unit', 'pdf', 'ui', 'deploy_pages']],
  ['opportunity room UI test', ['scripts/check-room.mjs'], ['build', 'ui']],
  ['job posting formatter test', ['scripts/check-job-posting.mjs'], ['unit']],
  ['UI test', ['scripts/check-ui-accessibility.mjs'], ['build', 'ui']],
  ['dependency update', ['app-v2/package-lock.json'], flags],
  ['embedded published module', ['modules/apply/data.json'], ['build', 'unit', 'ui', 'deploy_pages']],
  ['mixed backend and frontend', ['worker/src/jobs/ranking.js', 'app-v2/src/screens/Discover.tsx'], ['build', 'unit', 'ui', 'worker', 'deploy_pages', 'deploy_worker']],
  ['new production directory', ['new-service/runtime.ts'], flags],
];
for (const [name, paths, expected] of cases) test(name, () => {
  assert.deepEqual(selected(planChanges(paths)), expected);
});
test('manual/full fallback never silently selects no tests', () => {
  assert.deepEqual(selected(planChanges([], { forceFull: true })), flags);
});
test('invalid paths fail instead of turning into docs-only success', () => {
  for (const path of ['', '/docs/x.md', '../docs/x.md', 'a/../docs/x.md', 'docs\\x.md', null]) {
    assert.throws(() => planChanges([path]), /Invalid/);
  }
});
test('pagination finds production change after the first 300 files', async () => {
  const files = Array.from({ length: 401 }, (_, i) => ({ filename: `docs/note-${i}.md` }));
  files[400] = { filename: 'worker/src/index.js' };
  const pages = [];
  const paths = await pullRequestPaths({ changedFiles: 401, getPage: async page => {
    pages.push(page); return files.slice((page - 1) * 100, page * 100);
  } });
  assert.deepEqual(pages, [1, 2, 3, 4, 5]);
  assert.deepEqual(selected(planChanges(paths)), flags);
});
test('renaming runtime code to a document still selects its original coverage', async () => {
  const paths = await pullRequestPaths({ changedFiles: 1, getPage: async () => [
    { filename: 'docs/retired.md', previous_filename: 'worker/src/index.js', status: 'renamed' },
  ] });
  assert.equal(planChanges(paths).worker, true);
  assert.equal(planChanges(paths).deploy_worker, true);
});
test('missing and capped file lists request full coverage', async () => {
  assert.equal(await pullRequestPaths({ changedFiles: 2, getPage: async page => page === 1 ? [{ filename: 'README.md' }] : [] }), null);
  assert.equal(await pullRequestPaths({ changedFiles: 3001, getPage: async () => { throw new Error('must not truncate'); } }), null);
  assert.equal(await pullRequestPaths({ changedFiles: undefined, getPage: async () => [] }), null);
});
test('failed API request does not silently downgrade to documentation', async () => {
  await assert.rejects(pullRequestPaths({ changedFiles: 1, getPage: async () => { throw new Error('HTTP 403'); } }), /403/);
});
test('real multi-commit push diff includes deleted and renamed production inputs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'greenroom-ci-scope-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.name', 'CI fixture'); git('config', 'user.email', 'fixture@example.com');
    mkdirSync(join(dir, 'worker/src'), { recursive: true }); mkdirSync(join(dir, 'docs'));
    writeFileSync(join(dir, 'worker/src/index.js'), '// fixture\n'); git('add', '.'); git('commit', '-qm', 'base');
    const before = git('rev-parse', 'HEAD');
    git('mv', 'worker/src/index.js', 'docs/retired.md'); git('commit', '-qm', 'rename runtime');
    writeFileSync(join(dir, 'README.md'), '# last commit only changes docs\n'); git('add', '.'); git('commit', '-qm', 'docs');
    const after = git('rev-parse', 'HEAD'); git('remote', 'add', 'origin', dir);
    const event = join(dir, 'event.json'), output = join(dir, 'output');
    writeFileSync(event, JSON.stringify({ before, after })); writeFileSync(output, '');
    execFileSync(process.execPath, [fileURLToPath(new URL('./plan.mjs', import.meta.url))], {
      cwd: dir, env: { ...process.env, GITHUB_EVENT_NAME: 'push', GITHUB_EVENT_PATH: event, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: '' }, stdio: 'pipe',
    });
    assert.match(readFileSync(output, 'utf8'), /deploy_worker=true/);
    assert.match(readFileSync(output, 'utf8'), /pdf=true/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('new tests fail before expensive work, including manual full runs', () => {
  for (const path of ['scripts/check-new-contract.mjs', 'scripts/test-new.mjs', 'scripts/lib/check-new-helper.mjs']) {
    for (const forceFull of [false, true]) {
      assert.throws(() => planChanges([path], { forceFull }), /Unclassified test.*test-catalog.json/);
    }
  }
});

test('chat sidebar regression selects frontend gates without PDF or backend', () => {
  const plan = planChanges([
    'app-v2/src/components/shell/AiPanel.tsx',
    'app-v2/src/components/shell/AppShell.tsx',
    'app-v2/src/components/shell/ThreadHistory.tsx',
    'app-v2/src/components/shell/ThreadHistoryView.tsx',
    'app-v2/src/dev/catalog/Content.tsx',
    'app-v2/src/dev/catalog/Inventory.tsx',
    'app-v2/src/dev/catalog/catalog.css',
    'app-v2/src/dev/catalog/inventory.generated.json',
    'app-v2/src/dev/catalog/registry.ts',
    'app-v2/src/styles/shell.css',
    'scripts/check-agent-stop.mjs', 'scripts/check-chat.mjs',
    'scripts/check-mobile-shell.mjs', 'scripts/check-thread-history.mjs',
  ]);
  assert.deepEqual(selected(plan), ['build', 'unit', 'ui', 'deploy_pages']);
  assert.deepEqual(plan.localChecks, ['scripts/check-chat.mjs', 'scripts/check-thread-history.mjs']);
});

test('test-only changes never deploy and expensive suites stay separate', () => {
  for (const [path, expected] of [
    ['scripts/check-mobile-shell.mjs', ['build']],
    ['scripts/check-agent-stop.mjs', ['unit']],
    ['scripts/lib/check-pdf-borders.mjs', ['pdf']],
    ['scripts/check-gen.mjs', ['worker']],
    ['scripts/check-pay-flow.mjs', ['build']],
    ['scripts/check-sync-snapshot.mjs', ['unit']],
  ]) assert.deepEqual(selected(planChanges([path])), expected, path);
});

test('unknown shared frontend and global styles still exercise PDF', () => {
  for (const path of ['app-v2/src/components/NewShared.tsx', 'app-v2/src/styles/tokens.css', 'app-v2/src/styles/base.css', 'app-v2/src/i18n.tsx', 'app-v2/src/lib/resume-pdf.ts', 'app-v2/src/screens/ResumeStudio.tsx']) {
    assert.equal(planChanges([path]).pdf, true, path);
  }
});

test('mixed sidebar and shared language changes retain PDF but not backend', () => {
  const plan = planChanges(['app-v2/src/components/shell/AppShell.tsx', 'app-v2/src/i18n.tsx', 'scripts/check-chat.mjs']);
  assert.deepEqual(selected(plan), ['build', 'unit', 'pdf', 'ui', 'deploy_pages']);
});

test('a renamed test keeps its old category and requires classification of the new name', async () => {
  const paths = await pullRequestPaths({ changedFiles: 1, getPage: async () => [
    { filename: 'scripts/check-new-name.mjs', previous_filename: 'scripts/check-gen.mjs', status: 'renamed' },
  ] });
  assert.throws(() => planChanges(paths), /Unclassified test: scripts\/check-new-name.mjs/);
  assert.deepEqual(selected(planChanges(['docs/retired-test.md', 'scripts/check-gen.mjs'])), ['worker']);
});

test('real planner writes local acceptance separately and rejects new unmapped scripts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'greenroom-ci-plan-summary-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  try {
    git('init', '-q'); git('config', 'user.name', 'CI fixture'); git('config', 'user.email', 'fixture@example.com');
    writeFileSync(join(dir, 'README.md'), '# fixture'); git('add', '.'); git('commit', '-qm', 'base');
    const before = git('rev-parse', 'HEAD'); git('remote', 'add', 'origin', dir);
    mkdirSync(join(dir, 'scripts')); writeFileSync(join(dir, 'scripts/check-chat.mjs'), '// fixture');
    git('add', '.'); git('commit', '-qm', 'known test');
    const event = join(dir, 'event.json'), output = join(dir, 'output'), summary = join(dir, 'summary');
    const run = () => execFileSync(process.execPath, [fileURLToPath(new URL('./plan.mjs', import.meta.url))], {
      cwd: dir, env: { ...process.env, GITHUB_EVENT_NAME: 'push', GITHUB_EVENT_PATH: event, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary }, stdio: 'pipe',
    });
    writeFileSync(event, JSON.stringify({ before, after: git('rev-parse', 'HEAD') })); run();
    assert.match(readFileSync(output, 'utf8'), /worker=false/);
    assert.match(readFileSync(output, 'utf8'), /pdf=false/);
    assert.match(readFileSync(summary, 'utf8'), /Separate local acceptance[\s\S]*scripts\/check-chat.mjs/);
    writeFileSync(join(dir, 'scripts/check-unclassified.mjs'), '// fixture');
    git('add', 'scripts/check-unclassified.mjs'); git('commit', '-qm', 'unclassified test');
    writeFileSync(event, JSON.stringify({ before, after: git('rev-parse', 'HEAD') }));
    writeFileSync(output, ''); writeFileSync(summary, '');
    assert.throws(run, /Unclassified test/);
    assert.equal(readFileSync(output, 'utf8'), '');
    assert.equal(readFileSync(summary, 'utf8'), '');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
