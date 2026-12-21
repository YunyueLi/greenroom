import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'yaml';
const load = path => parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
const ci = load('.github/workflows/ci.yml');
const deploy = load('.github/workflows/deploy-pages.yml');
const action = load('.github/actions/ci-plan/action.yml');

test('one stable required check covers config-only changes and business failures', () => {
  assert.deepEqual(Object.keys(ci.jobs), ['linux']);
  assert.equal(ci.jobs.linux.name, 'all-checks');
  assert.match(ci.jobs.linux.if, /draft == false/);
  assert.ok(ci.on.pull_request.types.includes('ready_for_review'));
  assert.equal(ci.jobs.linux.steps[1].uses, './.github/actions/ci-plan');
  assert.ok(!ci.on.pull_request.paths && !ci.on.pull_request['paths-ignore']);
  assert.ok(ci.jobs.linux['timeout-minutes'] <= 20);
});
test('every existing business suite keeps its command and stops on previous failure', () => {
  const expected = {
    'check:resume:pdf-fonts': 'pdf', 'check:resume:pdf --': 'pdf',
    'bash scripts/build-pages.sh': 'build', 'npm run test:unit': 'unit',
    'run check:ui --': 'ui', 'check-ui-catalog.mjs': 'ui', 'check-mock-interaction.mjs': 'ui',
    'run check:ui:a11y': 'ui', 'run test:integration': 'worker', 'check-gen.mjs': 'worker',
    'run test:security': 'worker', 'run test:concurrency': 'worker',
  };
  for (const [command, flag] of Object.entries(expected)) {
    const step = ci.jobs.linux.steps.find(step => step.run?.includes(command));
    assert.ok(step, `${command} must not disappear`);
    assert.equal(step.if, `steps.scope.outputs.${flag} == 'true'`);
    assert.ok(!step['continue-on-error']);
  }
});
test('full diagnostics only run on failures, with a one-day lifetime', () => {
  const uploads = ci.jobs.linux.steps.filter(step => step.uses?.startsWith('actions/upload-artifact@'));
  assert.equal(uploads.length, 2);
  const small = uploads.find(step => step.with.name === 'worker-tests');
  assert.equal(small.with.path.trim(), 'reports/**/*.xml\nreports/**/*.json');
  assert.equal(small.with['retention-days'], 3);
  const full = uploads.find(step => step.with.name === 'ci-failure-diagnostics');
  assert.equal(full.if, '${{ failure() && !cancelled() }}');
  assert.equal(full.with['retention-days'], 1);
});
test('production depends on successful planning and separates Worker from Pages', () => {
  assert.equal(deploy.jobs.deploy.needs, 'changes');
  assert.equal(deploy.jobs.deploy.if, "needs.changes.outputs.deploy_pages == 'true' || needs.changes.outputs.deploy_worker == 'true'");
  assert.ok(!deploy.on.push.paths && !deploy.on.push['paths-ignore']);
  for (const [name, target] of [['Deploy Worker before Pages', 'deploy_worker'], ['Verify the live Worker', 'deploy_worker'], ['Build Pages artifact', 'deploy_pages'], ['Deploy to Cloudflare Pages', 'deploy_pages'], ['Verify the live site', 'deploy_pages']]) {
    const step = deploy.jobs.deploy.steps.find(step => step.name === name);
    assert.equal(step.if, `needs.changes.outputs.${target} == 'true'`);
    assert.ok(!step['continue-on-error']);
  }
});
test('PR and deployment use the same tested policy before credentials or installs', () => {
  assert.equal(deploy.jobs.changes.steps[1].uses, './.github/actions/ci-plan');
  assert.match(action.runs.steps[1].run, /npm test --prefix scripts\/ci/);
  assert.match(action.runs.steps[1].run, /lint-workflows\.sh/);
  assert.equal(action.runs.steps.at(-1).run, 'node scripts/ci/plan.mjs');
  for (const key of ['pdf', 'ui', 'worker', 'build', 'deploy_pages', 'deploy_worker', 'app']) {
    assert.equal(action.outputs[key].value, '${{ steps.scope.outputs.' + key + ' }}');
  }
});

test('test-only changes cannot start frontend acceptance in a Worker-only deployment', () => {
  for (const step of deploy.jobs.deploy.steps.filter(step => /needs.changes.outputs.(pdf|ui) ==/.test(step.if ?? ''))) {
    assert.ok(step.if.startsWith("needs.changes.outputs.deploy_pages == 'true' && "));
  }
});
test('a configuration merge cannot cancel a running production deployment', () => {
  assert.ok(!deploy.concurrency);
  assert.equal(deploy.jobs.deploy.concurrency.group, 'greenroom-pages-production');
  assert.equal(deploy.jobs.deploy.concurrency['cancel-in-progress'], false);
  assert.equal(deploy.jobs.deploy.concurrency.queue, 'max');
});

test('validate the concurrency queue field not yet recognized by actionlint 1.7.12', () => {
  for (const file of readdirSync(new URL('../../.github/workflows/', import.meta.url)).filter(file => /\.ya?ml$/.test(file))) {
    const workflow = load(`.github/workflows/${file}`);
    for (const concurrency of [workflow.concurrency, ...Object.values(workflow.jobs).map(job => job.concurrency)]) {
      if (typeof concurrency !== 'object' || concurrency === null || !('queue' in concurrency)) continue;
      assert.ok(['single', 'max'].includes(concurrency.queue), file);
      assert.notEqual(concurrency['cancel-in-progress'], true, file);
    }
  }
});
