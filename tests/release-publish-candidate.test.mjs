import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const yaml = createRequire(import.meta.url)('js-yaml');
const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const workflow = yaml.load(read('.github/workflows/publish-candidate.yml'));
const pages = yaml.load(read('.github/workflows/pages-static.yml'));
const prValidation = yaml.load(read('.github/workflows/pr-validation.yml'));
const backend = yaml.load(read('.github/workflows/apps-script-sync.yml'));
const diagnostic = yaml.load(read('.github/workflows/apps-script-database-diagnostic.yml'));
const script = workflow.jobs.publish.steps.find(step => step.uses === 'actions/github-script@f28e40c7f34bde8b3046d885e986cb6290c5673b').with.script;
const repository = 'example/gnc';
const headSha = '1'.repeat(40);
const mergeSha = '2'.repeat(40);
const baseSha = '3'.repeat(40);
const openCodexPr = { state: 'open', merged: false, merge_commit_sha: null, auto_merge: null,
  head: { ref: 'codex/aura-repair', sha: headSha, repo: { full_name: repository } } };

function fixture(options = {}) {
  const eventRun = { id: 71, run_attempt: 2, head_sha: headSha,
    head_repository: { full_name: repository }, event: 'pull_request', conclusion: 'success', pull_requests: [], ...options.eventRun };
  const validatedRun = { id: 71, run_attempt: 2, path: '.github/workflows/performance-monitor.yml',
    event: 'pull_request', status: 'completed', conclusion: 'success', head_sha: headSha,
    head_repository: { full_name: repository }, ...options.validatedRun };
  let pr = { number: 18, state: 'closed', draft: false, merged: true, merge_commit_sha: mergeSha,
    base: { ref: 'main', repo: { full_name: repository } },
    head: { ref: 'candidate', sha: headSha, repo: { full_name: repository } }, ...options.pr };
  const candidates = options.candidates ?? [pr];
  const calls = { associated: [], merges: [], dispatches: [], notices: [], warnings: [], workflowRuns: [], events: [] };
  const fastJob = { name: 'validation / fast-pr', run_id: 71, head_sha: headSha, status: 'completed', conclusion: 'success',
    steps: ['Validate inline application scripts', 'Run focused release tooling contracts']
      .map(name => ({ name, status: 'completed', conclusion: 'success' })) };
  const jobs = typeof options.jobs === 'function' ? options.jobs([fastJob]) : options.jobs ?? [fastJob];
  const workflowRuns = options.workflowRuns ?? [];
  const api = {
    actions: {
      getWorkflowRun: async args => {
        calls.events.push(`get:${args.run_id}`);
        return { data: validatedRun };
      },
      listJobsForWorkflowRunAttempt: async args => {
        assert.deepEqual(JSON.parse(JSON.stringify(args)), { owner: 'example', repo: 'gnc', run_id: 71, attempt_number: 2, per_page: 100 });
        return { data: { jobs } };
      },
      listWorkflowRuns: async args => {
        calls.workflowRuns.push(args);
        const values = Array.isArray(workflowRuns) ? workflowRuns : (workflowRuns[args.workflow_id] || []);
        const path = args.workflow_id === 'pages-static.yml' ? '.github/workflows/pages-static.yml' : '';
        return { data: values.map(candidate => ({ path, head_repository: { full_name: repository }, ...candidate })) };
      },
      createWorkflowDispatch: async args => {
        calls.dispatches.push(args);
        calls.events.push(`dispatch:${args.workflow_id}`);
        return { status: 204 };
      },
    },
    repos: {
      listPullRequestsAssociatedWithCommit: async args => { calls.associated.push(args); return { data: candidates }; },
      getCommit: async args => ({ data: { sha: args.commit_sha, parents: options.mergeParents ?? [{ sha: baseSha }, { sha: '4'.repeat(40) }] } }),
    },
    pulls: {
      get: async () => ({ data: pr }),
      merge: async args => {
        calls.merges.push(args);
        const result = options.mergeResult ?? { merged: true, sha: mergeSha };
        if (result.merged) pr = { ...pr, state: 'closed', merged: true, merge_commit_sha: mergeSha };
        return { data: result };
      },
    },
    git: { getRef: async args => ({ data: { object: { sha: options.mainSha ?? mergeSha } } }) },
  };
  const github = { rest: api, paginate: async (method, args) => (await method(args)).data };
  const context = { repo: { owner: 'example', repo: 'gnc' }, payload: { workflow_run: eventRun } };
  const core = { notice: message => calls.notices.push(message), warning: message => calls.warnings.push(message) };
  return { calls, pr, async execute() {
    await vm.runInNewContext(`(async () => {\n${script}\n})()`, { github, context, core, Buffer,
      Date, setTimeout: callback => setTimeout(callback, 0) });
    return calls;
  } };
}

test('trusted validation dispatches the unified coordinator with validated merge and base commits', async () => {
  const f = fixture();
  await f.execute();
  assert.equal(f.calls.dispatches.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls.dispatches)), [
    { owner: 'example', repo: 'gnc', workflow_id: 'pages-static.yml', ref: 'main', inputs: { 'expected-commit': mergeSha, 'base-commit': baseSha } },
  ]);
  assert.deepEqual(f.calls.workflowRuns.map(run => run.workflow_id), ['pages-static.yml']);
  assert.deepEqual(f.calls.merges, []);
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls.associated)), [{ owner: 'example', repo: 'gnc', commit_sha: headSha, per_page: 100 }]);
});

test('coordinator dispatch has no package-version or backend-state branch', async () => {
  const f = fixture();
  await f.execute();
  assert.deepEqual(f.calls.dispatches.map(run => run.workflow_id), ['pages-static.yml']);
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls.dispatches[0].inputs)), { 'expected-commit': mergeSha, 'base-commit': baseSha });
});

test('empty workflow_run pull_requests are resolved from the validated commit', async () => {
  const f = fixture();
  await f.execute();
  assert.equal(f.calls.dispatches.length, 1);
  assert.equal(f.calls.associated[0].commit_sha, headSha);
});

test('an enabled deferred auto-merge uses the validated head as the merge guard', async () => {
  const f = fixture({ pr: { state: 'open', merged: false, merge_commit_sha: null, auto_merge: { enabled_by: { login: 'bot' } } } });
  await f.execute();
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls.merges)), [{ owner: 'example', repo: 'gnc', pull_number: 18, sha: headSha, merge_method: 'merge' }]);
  assert.equal(f.calls.dispatches.length, 1);
});

test('an open codex candidate without auto-merge is merged only after the exact successful validation run', async () => {
  const f = fixture({ pr: openCodexPr });
  await f.execute();
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls.merges)), [{ owner: 'example', repo: 'gnc', pull_number: 18, sha: headSha, merge_method: 'merge' }]);
  assert.equal(f.calls.dispatches.length, 1);
});

test('untrusted, failed, cancelled, superseded, or non-PR validation runs cannot publish', async t => {
  const cases = [
    ['failed', { validatedRun: { conclusion: 'failure' }, pr: openCodexPr }],
    ['cancelled', { validatedRun: { conclusion: 'cancelled' }, pr: openCodexPr }],
    ['wrong workflow', { validatedRun: { path: '.github/workflows/other.yml' }, pr: openCodexPr }],
    ['wrong attempt', { validatedRun: { run_attempt: 1 }, pr: openCodexPr }],
    ['wrong source event', { validatedRun: { event: 'push' }, pr: openCodexPr }],
    ['fork validation', { validatedRun: { head_repository: { full_name: 'fork/gnc' } }, pr: openCodexPr }],
    ['superseded successful run', { eventRun: { run_attempt: 3 }, pr: openCodexPr }],
    ['fork PR', { candidates: [{ ...fixture().pr, head: { ref: 'candidate', sha: headSha, repo: { full_name: 'fork/gnc' } } }] }],
    ['changed head', { candidates: [{ ...fixture().pr, head: { ref: 'candidate', sha: 'new-head', repo: { full_name: repository } } }] }],
    ['codex branch with changed head', { pr: { state: 'open', merged: false, merge_commit_sha: null, auto_merge: null,
      head: { ref: 'codex/aura-repair', sha: 'new-head', repo: { full_name: repository } } } }],
    ['non-main PR', { candidates: [{ ...fixture().pr, base: { ref: 'release', repo: { full_name: repository } } }] }],
    ['codex branch targeting non-main', { pr: { state: 'open', merged: false, merge_commit_sha: null, auto_merge: null,
      base: { ref: 'release', repo: { full_name: repository } },
      head: { ref: 'codex/aura-repair', sha: headSha, repo: { full_name: repository } } } }],
    ['ambiguous PR', { candidates: [fixture().pr, { ...fixture().pr, number: 19 }] }],
    ['closed without merge', { pr: { state: 'closed', merged: false, merge_commit_sha: null, auto_merge: null } }],
    ['non-codex branch without auto-merge opt-in', { pr: { state: 'open', merged: false, merge_commit_sha: null, auto_merge: null } }],
    ['draft PR', { pr: { draft: true } }],
    ['main advanced', { mainSha: 'newer-main-sha' }],
  ];
  for (const [name, options] of cases) await t.test(name, async () => {
    const f = fixture(options);
    await f.execute();
    assert.deepEqual(f.calls.dispatches, []);
    assert.deepEqual(f.calls.merges, []);
  });
});

test('queued, running, or successful handoffs deduplicate independently; a failed run can retry', async t => {
  for (const existing of [
    { status: 'queued', conclusion: null },
    { status: 'in_progress', conclusion: null },
    { status: 'completed', conclusion: 'success' },
  ]) await t.test(`${existing.status}/${existing.conclusion || 'pending'}`, async () => {
    const f = fixture({ workflowRuns: [{ head_branch: 'main', head_sha: mergeSha, event: 'workflow_dispatch', ...existing }] });
    await f.execute();
    assert.deepEqual(f.calls.dispatches, []);
  });
  const failed = fixture({ workflowRuns: [{ head_branch: 'main', head_sha: mergeSha, event: 'workflow_dispatch', status: 'completed', conclusion: 'failure' }] });
  await failed.execute();
  assert.equal(failed.calls.dispatches.length, 1);
});

test('missing, duplicate, failed or mismatched focused PR evidence never authorizes a merge', async t => {
  const cases = [
    ['missing job', () => []],
    ['duplicate job', jobs => [...jobs, jobs[0]]],
    ['wrong name', jobs => [{ ...jobs[0], name: 'validation / unit (1)' }]],
    ['wrong commit', jobs => [{ ...jobs[0], head_sha: 'f'.repeat(40) }]],
    ['wrong run', jobs => [{ ...jobs[0], run_id: 72 }]],
    ...['failure', 'skipped', 'cancelled'].map(conclusion => [conclusion, jobs => [{ ...jobs[0], conclusion }]]),
    ['incomplete job', jobs => [{ ...jobs[0], status: 'in_progress' }]],
    ['missing inline', jobs => [{ ...jobs[0], steps: jobs[0].steps.slice(1) }]],
    ['skipped tooling', jobs => [{ ...jobs[0], steps: jobs[0].steps.map(step => ({ ...step,
      conclusion: step.name === 'Run focused release tooling contracts' ? 'skipped' : step.conclusion })) }]],
    ['duplicate step', jobs => [{ ...jobs[0], steps: [...jobs[0].steps, jobs[0].steps[0]] }]],
  ];
  for (const [name, jobs] of cases) await t.test(name, async () => {
    const f = fixture({ pr: openCodexPr, jobs });
    await f.execute();
    assert.deepEqual(f.calls.merges, []);
    assert.deepEqual(f.calls.dispatches, []);
  });
});

test('an existing push-triggered Pages coordinator deduplicates the publisher handoff', async () => {
  const f = fixture({ workflowRuns: { 'pages-static.yml': [
    { head_branch: 'main', head_sha: mergeSha, event: 'push', status: 'in_progress' },
  ] } });
  await f.execute();
  assert.deepEqual(f.calls.dispatches, []);
});

test('a failed guarded merge cannot dispatch the backend handoff', async () => {
  const f = fixture({ pr: { state: 'open', merged: false, merge_commit_sha: null, auto_merge: { enabled_by: { login: 'bot' } } },
    mergeResult: { merged: false, message: 'head changed' } });
  await assert.rejects(f.execute(), /CANDIDATE_MERGE_NOT_COMPLETED/);
  assert.deepEqual(f.calls.dispatches, []);
});

test('a merge without a valid first parent cannot enter the coordinator', async () => {
  const f = fixture({ mergeParents: [] });
  await assert.rejects(f.execute(), /CANDIDATE_MERGE_BASE_NOT_VALIDATED/);
  assert.deepEqual(f.calls.dispatches, []);
});

test('the dispatcher is trusted, least-scoped, and cannot recursively dispatch itself', () => {
  assert.deepEqual(workflow.on.workflow_run.workflows, ['PWA and Supabase performance']);
  assert.deepEqual(workflow.on.workflow_run.types, ['completed']);
  assert.deepEqual(workflow.permissions, { contents: 'write', 'pull-requests': 'read', actions: 'write' });
  assert.match(workflow.jobs.publish.if, /workflow_run\.conclusion == 'success'/);
  assert.match(workflow.jobs.publish.if, /workflow_run\.event == 'pull_request'/);
  assert.match(workflow.jobs.publish.if, /head_repository\.full_name == github\.repository/);
  assert.equal(workflow.jobs.publish.steps.some(step => step.uses?.startsWith('actions/checkout@')), false);
  assert.deepEqual(workflow.jobs.publish.steps.filter(step => step.uses).map(step => step.uses), ['actions/github-script@f28e40c7f34bde8b3046d885e986cb6290c5673b']);
  assert.match(script, /getWorkflowRun/);
  assert.match(script, /run\.head_sha !== event\.head_sha/);
  assert.match(script, /pulls\.merge\([\s\S]*sha: run\.head_sha/);
  assert.match(script, /dispatchPagesOnce\(baseCommit\)/);
  assert.match(script, /getCommit\([\s\S]*commit_sha: pr\.merge_commit_sha/);
  assert.match(script, /'expected-commit': pr\.merge_commit_sha, 'base-commit': baseCommit/);
  assert.match(script, /CANDIDATE_MERGE_BASE_NOT_VALIDATED/);
  assert.doesNotMatch(script, /apps-script-sync\.yml|apps-script-deploy\.yml|waitForSuccessfulWorkflow|releaseVersion|scopedValidationReceipt/);
  assert.ok(workflow.jobs.publish['timeout-minutes'] < 40);
  assert.ok(Object.hasOwn(backend.on, 'workflow_dispatch'));
  assert.equal(Object.hasOwn(backend.on, 'push'), false, 'only a validated candidate or guarded recovery starts backend publication');
  assert.equal(diagnostic.name, 'Diagnose low-stock database connection');
  assert.ok(Object.hasOwn(diagnostic.on, 'workflow_dispatch'));
  assert.equal(diagnostic.jobs['diagnose-database'].if, "github.ref == 'refs/heads/main'");
  assert.doesNotMatch(script, /apps-script-database-diagnostic\.yml/);
  assert.ok(Object.hasOwn(pages.on, 'workflow_dispatch'));
  assert.deepEqual(pages.on.push.branches, ['main']);
  assert.ok(script.includes("['push', 'workflow_dispatch'].includes(candidate.event)"));
  assert.doesNotMatch(workflow.on.workflow_run.workflows.join(' '), /Publish validated candidate|Deploy static app to Pages/);
});

test('no pull-request workflow can merge early or enable auto-merge before validation', () => {
  const workflowDirectory = new URL('../.github/workflows/', import.meta.url);
  const names = fs.readdirSync(workflowDirectory).filter(name => /\.ya?ml$/i.test(name));
  assert.equal(names.includes('auto-merge.yml'), false, 'the old eager auto-merge workflow must stay removed');
  for (const name of names) {
    const candidate = yaml.load(fs.readFileSync(new URL(name, workflowDirectory), 'utf8'));
    if (!['pull_request', 'pull_request_target'].some(event => Object.hasOwn(candidate.on || {}, event))) continue;
    assert.doesNotMatch(JSON.stringify(candidate.jobs || {}), /gh\s+pr\s+merge|pulls\.merge\s*\(|enablePullRequestAutoMerge|mergePullRequest/i,
      `${name} must not merge or enable auto-merge from a pull-request event`);
  }
});

test('an existing coordinator run does not trigger a duplicate dispatch', async () => {
  const f = fixture({ workflowRuns: { 'pages-static.yml': [
    { head_branch: 'main', head_sha: mergeSha, event: 'workflow_dispatch', status: 'in_progress' },
  ] } });
  await f.execute();
  assert.deepEqual(f.calls.dispatches, []);
});

test('Pages publishes its same-run artifact only after selected validation and backend lanes succeed', () => {
  const publish = pages.jobs.deploy;
  assert.ok(publish.needs.includes('fast-gate'));
  assert.ok(publish.needs.includes('backend-publication'));
  assert.equal(backend.jobs['publish-pages'], undefined);
  assert.match(pages.jobs['fast-gate'].if, /github.ref == 'refs\/heads\/main'/);
  assert.match(JSON.stringify(pages.jobs['fast-gate']), /FRONTEND_MAIN_SUPERSEDED/);
  assert.doesNotMatch(JSON.stringify(pages.jobs['fast-gate']), /SUPABASE_SERVICE_ROLE_KEY|APPS_SCRIPT_DEPLOYMENT_ID|probe-production-auth-health/);
  const download = publish.steps.find(step => step.uses === './.github/actions/download-release');
  assert.match(download.with.digest, /needs[.]fast-gate[.]outputs[.]digest/);
  assert.match(download.with['run-id'], /github[.]run_id/);
  assert.match(download.with.commit, /github[.]sha/);
  const push = publish.steps.find(step => step.name === 'Deploy verified artifact to Pages');
  assert.match(push.run, /HEAD:gh-pages/);
  assert.doesNotMatch(push.run, /--force/);
  assert.match(push.run, /CNAME/);
  assert.match(push.run, /\.nojekyll/);
  assert.equal(publish.permissions.contents, 'write');
  assert.equal(publish.permissions.pages, 'write');
  const pagesBuild = publish.steps.find(step => step.name === 'Request the GitHub Pages build for the published branch');
  assert.match(pagesBuild.run, /pages\/builds/);
});

test('PR validation emits no publication proof and requires the single focused job', () => {
  assert.ok(prValidation.on.workflow_call);
  assert.equal(prValidation.on.workflow_call.inputs['run-frontend-tests'].default, true);
  assert.equal(prValidation.on.workflow_call.inputs['run-backend-tests'].default, true);
  assert.deepEqual(prValidation.on.workflow_call.outputs, undefined);
  assert.deepEqual(Object.keys(prValidation.jobs), ['fast-pr']);
  assert.equal(prValidation.jobs['fast-pr'].if, undefined);
  assert.doesNotMatch(JSON.stringify(prValidation.jobs['fast-pr'].steps), /artifact|proof|playwright|chromium|lighthouse|performance/i);
  assert.match(script, /listJobsForWorkflowRunAttempt/);
  assert.match(script, /attempt_number: run.run_attempt/);
  assert.match(script, /job.name === 'validation \/ fast-pr'/);
  for (const name of ['Validate inline application scripts', 'Run focused release tooling contracts']) {
    assert.ok(script.includes(name));
    assert.ok(prValidation.jobs['fast-pr'].steps.some(step => step.name === name));
  }
});

test('live notification requires both the current descriptor and immutable commit fingerprint', () => {
  const live = pages.jobs['exact-live'];
  assert.equal(live.needs, 'deploy');
  assert.equal(live.if, "${{ !cancelled() && needs.deploy.result == 'success' }}");
  const wait = live.steps.find(step => step.run === 'node scripts/wait-for-live-release.mjs');
  assert.equal(wait.env.REQUIRE_CURRENT_LIVE_DESCRIPTOR, '1');
  assert.equal(wait.env.EXPECTED_COMMIT, '${{ needs.deploy.outputs.build-commit }}');
  const report = live.steps.find(step => step.name === 'Report the verified live version');
  assert.ok(live.steps.indexOf(report) > live.steps.indexOf(wait));
  assert.match(report.run, /await readExpectedRelease\(\)/);
  assert.match(report.run, /deployment-fingerprint-lib\.mjs/);
  assert.match(report.run, /is now LIVE/);
  assert.match(report.run, /GITHUB_STEP_SUMMARY/);
});
