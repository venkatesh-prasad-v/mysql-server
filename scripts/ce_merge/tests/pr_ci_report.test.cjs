// Copyright (c) 2026, Oracle and/or its affiliates.
// Exercise the actual github-script bodies with local GitHub API fixtures.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
const policy = require(path.join(root, '.github/ce-merge-policy.json'));
const workflow = fs.readFileSync(path.join(root, '.github/workflows/pr-ci-report.yml'), 'utf8');
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const [resolve, publish] = [...workflow.matchAll(/script: \|\n((?: {12}.*\n|\n)+)/g)]
  .map(([, body]) => new AsyncFunction('context', 'github', 'core', 'process', body));

async function report(base, { associated = [], retarget, ambiguous = false } = {}) {
  const repo = { id: 1, full_name: 'org/server' };
  const fork = { id: 2, full_name: 'dev/server', owner: { login: 'dev' } };
  const head = { repo: fork, ref: 'fix', sha: 'a'.repeat(40) };
  const pull = { number: 5, state: 'open', head, base: { repo, ref: base } };
  const run = {
    name: 'PR Build', path: '.github/workflows/pr-build.yml', workflow_id: 4,
    id: 10, run_attempt: 1, run_number: 1, event: 'pull_request', status: 'completed',
    conclusion: 'success', repository: repo, head_repository: fork, head_sha: head.sha,
    head_branch: head.ref, pull_requests: associated,
  };
  const context = { repo: { owner: 'org', repo: 'server' },
                    payload: { repository: repo, workflow_run: run } };
  const statuses = [];
  const outputs = {};
  const core = { warning() {}, info() {}, setOutput(k, v) { outputs[k] = v; } };
  const github = {
    rest: {
      actions: {
        getWorkflow: async () => ({ data: { id: 4, name: run.name, path: run.path } }),
        getWorkflowRun: async () => ({ data: run }),
        listWorkflowRuns: () => [run],
        listJobsForWorkflowRun: () => ['gcc', 'clang'].map(cc => ({
          name: 'Debug build (' + cc + ')', status: 'completed', run_attempt: 1,
          steps: [{ name: 'Build', conclusion: 'success' }],
        })),
      },
      pulls: {
        list: args => (ambiguous ? [pull, { ...pull, number: 6, base: { repo, ref: 'trunk' } }] : [pull])
          .filter(pr => !args.base || pr.base.ref === args.base),
        get: async () => ({ data: pull }),
        listFiles: () => [],
      },
      repos: { createCommitStatus: async status => statuses.push(status.state) },
      issues: { getLabel() {}, updateLabel() {}, removeLabel() {}, addLabels() {} },
    },
    paginate: (fn, args) => fn(args),
  };
  await resolve(context, github, core);
  if (outputs.ready === 'true') {
    if (retarget) pull.base.ref = retarget;
    const env = {};
    for (const [, key, field] of workflow.matchAll(/(SOURCE_\w+): \$\{\{ needs.resolve.outputs\.(\w+) \}\}/g)) {
      env[key] = outputs[field];
    }
    await publish(context, github, core, { env });
  }
  return statuses;
}

for (const base of policy.branches) {
  test('reports fork PRs targeting ' + base, async () => {
    assert.deepEqual(await report(base), ['success']);
  });
}

test('rejects unsupported, ambiguous, mismatched and retargeted PRs', async () => {
  assert.deepEqual(await report('unrelated'), []);
  assert.deepEqual(await report('8.0', { ambiguous: true }), []);
  assert.deepEqual(await report('8.0', { associated: [{ number: 5, base: { ref: '8.4' } }] }), []);
  assert.deepEqual(await report('8.0', { retarget: '8.4' }), []);
});
