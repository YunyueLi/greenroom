import { isTestScript, testClassification } from './test-catalog.mjs';

// One policy for PR checks and main-branch deployment. Unknown changes fail closed.
export const flags = ['build', 'unit', 'pdf', 'ui', 'worker', 'deploy_pages', 'deploy_worker'];
const front = ['build', 'unit', 'ui'];

export function planChanges(paths, { forceFull = false } = {}) {
  const plan = Object.fromEntries(flags.map(key => [key, false]));
  const reasons = new Set();
  const localChecks = new Set();
  const enable = (keys, reason) => { for (const key of keys) plan[key] = true; reasons.add(reason); };
  if (forceFull) enable(flags, 'manual or incomplete change list: full validation');
  for (const path of paths) {
    if (typeof path !== 'string' || !path || path.startsWith('/') || path.includes('\\') ||
        path.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new Error('Invalid repository-relative changed path');
    }
    // These documents are rendered and published, so check before generic docs.
    if (/^docs\/(legal|manual)\//.test(path)) {
      enable(['build', 'deploy_pages'], 'published documentation');
    } else if (/^(\.github\/|scripts\/ci\/)/.test(path)) {
      reasons.add('workflow policy and configuration checks');
    } else if (/^docs\//.test(path) ||
        /^[^/]+\.md$/.test(path) || /^auth-worker\/[^/]+\.md$/.test(path) || ['app-v2/README.md', 'worker/README.md', 'prompts/README.md', 'scripts/README.md'].includes(path)) {
      reasons.add('engineering documentation');
    } else if (isTestScript(path)) {
      const { checks, execution, group } = testClassification(path);
      enable(checks, `classified tests: ${group}`);
      if (execution !== 'automatic') localChecks.add(path);
    } else if (/^auth-worker\/(tests\/|scripts\/)/.test(path)) {
      enable(['worker'], 'authentication service checks and migration tooling');
    } else if (/^auth-worker\//.test(path)) {
      enable(['worker','deploy_worker'], 'authentication and workspace service');
    } else if (/^worker\/(test\/|vitest\.config\.)/.test(path)) {
      enable(['worker'], 'Worker regression tests');
    } else if (path === 'worker/src/index.js' || /^worker\/src\/(config|commercialization)\//.test(path) ||
        /^worker\/(migrations\/|share-migrations\/|.*schema\.sql$|wrangler\.)/.test(path) ||
        /^app-v2\/src\/(data\/|lib\/(auth|api|sync|credits|gen|agent|auto-apply))/.test(path) ||
        /^(app-v2\/|worker\/)?package(-lock)?\.json$/.test(path) || /^app-v2\/patches\//.test(path)) {
      enable(flags, 'shared contracts, entrypoints or dependencies');
    } else if (/^prompts\//.test(path)) {
      enable(['build', 'unit', 'worker', 'deploy_worker'], 'prompt and tool contracts');
    } else if (/^worker\/src\//.test(path)) {
      enable(['worker', 'deploy_worker'], 'Worker implementation');
    } else if (/^app-v2\//.test(path)) {
      enable([...front, 'deploy_pages'], 'frontend implementation');
      // Route screens, shell and isolated catalogue do not render PDF.
      // Unknown shared files, global CSS and resume code retain PDF coverage.
      if (!/^app-v2\/src\/screens\/(?!Resume)/.test(path) &&
          !/^app-v2\/src\/(components\/shell\/|dev\/|styles\/shell\.css$)/.test(path)) enable(['pdf'], 'shared frontend or resume rendering');
    } else if (/^(brand\/|modules\/|extension\/|config\/pages\/)/.test(path)) {
      enable([...front, 'deploy_pages'], 'published assets or extension');
    } else {
      enable(flags, 'unmapped production input: full validation');
    }
  }
  plan.app = plan.build || plan.unit || plan.pdf || plan.ui || plan.worker; // check-gen uses app esbuild.
  plan.business = plan.app || plan.worker;
  plan.reasons = [...reasons];
  plan.localChecks = [...localChecks].sort();
  return plan;
}

// Do not let a renamed production file hide behind its new documentation name.
export async function pullRequestPaths({ changedFiles, getPage }) {
  if (!Number.isInteger(changedFiles) || changedFiles < 0 || changedFiles > 3000) return null;
  const entries = [];
  for (let page = 1; page <= 30 && entries.length < changedFiles; page++) {
    const batch = await getPage(page);
    if (!Array.isArray(batch) || batch.length === 0) break;
    entries.push(...batch);
  }
  if (entries.length !== changedFiles) return null;
  return entries.flatMap(file => [file.filename, ...(file.previous_filename ? [file.previous_filename] : [])]);
}
