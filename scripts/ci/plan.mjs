import { readFileSync, appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { planChanges, pullRequestPaths } from './scope.mjs';

const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
let paths = [];
let forceFull = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch';
if (!forceFull) {
  if (process.env.GITHUB_EVENT_NAME === 'pull_request') {
    const repo = process.env.GITHUB_REPOSITORY;
    const number = event.pull_request?.number;
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !Number.isInteger(number)) throw new Error('Invalid PR identity');
    paths = await pullRequestPaths({
      changedFiles: event.pull_request.changed_files,
      getPage: async page => {
        const response = await fetch(`https://api.github.com/repos/${repo}/pulls/${number}/files?per_page=100&page=${page}`, {
          headers: { authorization: `Bearer ${process.env.GH_TOKEN}`, accept: 'application/vnd.github+json' },
          signal: AbortSignal.timeout(30000),
        });
        if (!response.ok) throw new Error(`Unable to list PR changes: HTTP ${response.status}`);
        return response.json();
      },
    });
    forceFull = paths === null;
  } else if (process.env.GITHUB_EVENT_NAME === 'push') {
    const { before, after } = event;
    if (!/^[a-f0-9]{40}$/.test(before) || !/^[a-f0-9]{40}$/.test(after)) throw new Error('Invalid push revisions');
    if (/^0+$/.test(before)) forceFull = true;
    else {
      // Compare complete trees, including every commit in a multi-commit push.
      // No API's 300-file diff limit; --no-renames preserves both sides of a rename.
      execFileSync('git', ['fetch', '--no-tags', '--depth=1', 'origin', before], { stdio: 'inherit' });
      paths = execFileSync('git', ['diff', '--name-only', '-z', '--no-renames', before, after], { maxBuffer: 32 * 1024 * 1024 })
        .toString().split('\0').filter(Boolean);
    }
  } else throw new Error('Unsupported workflow event');
}
const plan = planChanges(paths ?? [], { forceFull });
for (const [key, value] of Object.entries(plan)) {
  if (typeof value === 'boolean') appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
}
console.log(JSON.stringify(plan, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  const selected = Object.entries(plan).filter(([, value]) => value === true).map(([key]) => `- ${key}`);
  const summary = [
    '## Selected checks', '', selected.join('\n') || '- Configuration only', '', plan.reasons.join('; '), '',
  ];
  if (plan.localChecks.length) summary.push(
    '## Separate local acceptance', '',
    'These scripts are classified, but the selected CI suites do not execute them. Run their documented local acceptance separately; this CI result is not evidence that these scripts passed.', '',
    ...plan.localChecks.map(path => `- ${path}`), '',
  );
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join('\n'));
}
