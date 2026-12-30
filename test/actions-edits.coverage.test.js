// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What test/actions-edits.test.js leaves out of src/main/actions-edits.ts: the answers gh gives when it fails or says
// nothing, the shapes of the checks, and the ways a download or a log can end.
const srcPaths = require('../testing/paths');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const pr = require(srcPaths.file('src/main/pull-requests.ts'));
const actions = require(srcPaths.file('src/main/actions.ts'));
const edits = require(srcPaths.file('src/main/actions-edits.ts'));

const DIR = '/code/widgets';
const OK = { code: 0, stderr: '', stdout: '' };

function setup(answer = () => OK, { remotes = [{ name: 'origin', url: 'https://github.com/acme/widgets.git' }] } = {}) {
  const calls = [];
  pr.init({
    git: { remoteList: async () => remotes, configListIncludes: async () => [] },
    runGh: async (args, opts = {}) => {
      calls.push({ args, opts });
      return answer(args, opts, calls.length);
    },
  });
  return calls;
}

beforeEach(() => actions.resetCaches());

test('the checks of the fields refuse what is the wrong shape', () => {
  assert.equal(edits.isInputs(null), false);
  assert.equal(edits.isInputs('text'), false);
  assert.equal(edits.isInputs([]), false);
  assert.equal(edits.isInputs({ a: 'x' }), true);
  const bad = (params) => 'error' in edits.checkParams(params);
  assert.equal(bad({ kind: 'dispatch', workflowId: 'a/b.yml', ref: 'main' }), true);
  assert.equal(bad({ kind: 'dispatch', workflowId: 5, ref: 'main', inputs: [] }), true);
  assert.equal(bad({ kind: 'delete-cache', key: 'a\u0001b' }), true);
  assert.equal(bad({ kind: 'delete-cache', key: '' }), true);
  assert.equal(bad({ kind: 'delete-cache', key: 'k'.repeat(513) }), true);
  assert.equal(bad({ kind: 'delete-cache', key: 'k', ref: 'refs/heads/a b' }), true);
  assert.equal(bad({ kind: 'delete-cache', key: 'k', ref: 'refs/other/x' }), true);
  assert.equal(bad({ kind: 'delete-cache', key: 'k', ref: 'refs/tags/v1' }), false);
  assert.equal(bad({ kind: 'review-deployments', runId: 1, environmentIds: [1], state: 'approved', comment: 'x'.repeat(65537) }), true);
  assert.equal(bad({ kind: 'review-deployments', runId: 1, environmentIds: Array(101).fill(1), state: 'approved' }), true);
  assert.equal(bad({ kind: 'runner-labels', runnerId: 1, labels: Array(101).fill('a') }), true);
  assert.equal(bad({ kind: 'runner-labels', runnerId: 1, labels: 'gpu' }), true);
});

test('what each change says when it is done', () => {
  const done = (params) => {
    const checked = edits.checkParams(params);
    return checked.spec.done(checked.fields);
  };
  assert.equal(done({ kind: 'rerun', runId: 1 }), 'Re-running all jobs.');
  assert.equal(done({ kind: 'rerun', runId: 1, failedOnly: true }), 'Re-running the failed jobs.');
  assert.equal(done({ kind: 'review-deployments', runId: 1, environmentIds: [1], state: 'approved' }), 'Approved: deploying to the environment.');
  assert.equal(done({ kind: 'review-deployments', runId: 1, environmentIds: [1, 2], state: 'approved' }), 'Approved: deploying to 2 environments.');
  assert.equal(done({ kind: 'review-deployments', runId: 1, environmentIds: [1], state: 'rejected' }), 'Rejected: the run will not deploy.');
  assert.equal(done({ kind: 'delete-cache', cacheId: 4 }), 'Cache deleted.');
  assert.equal(done({ kind: 'delete-cache', key: 'k' }), 'The caches with that key are deleted.');
  assert.equal(done({ kind: 'rerun-job', jobId: 4 }), 'Re-running the job.');
  assert.equal(edits.KINDS['review-deployments'].body({ environmentIds: [1], state: 'rejected' }).comment, '', 'no comment: an empty one');
});

test('a review of deployments sends its comment, and a cache by key may name no ref', async () => {
  const calls = setup();
  await edits.edit(DIR, { kind: 'delete-cache', key: 'npm' });
  assert.equal(calls[0].args.at(-1), 'repos/acme/widgets/actions/caches?key=npm');
  await edits.edit(DIR, { kind: 'review-deployments', runId: 1, environmentIds: [3], state: 'rejected' });
  assert.deepEqual(JSON.parse(calls[1].opts.input), { environment_ids: [3], state: 'rejected', comment: '' });
  await edits.edit(DIR, { kind: 'rerun-job', jobId: 7 });
  assert.equal(calls[2].opts.input, null, 'no debug logging: no body');
});

test('a gh that cannot run, or a repository that cannot be found, is an answer and not a throw', async () => {
  setup(() => {
    throw new Error('gh timed out');
  });
  assert.deepEqual(await edits.edit(DIR, { kind: 'cancel', runId: 1 }), { error: 'gh timed out', code: 'gh-failed' });
  setup(() => {
    throw Object.assign(new Error('x'), { code: 'gh-missing' });
  });
  assert.equal((await edits.edit(DIR, { kind: 'cancel', runId: 1 })).code, 'gh-missing');
  setup(() => OK, { remotes: [] });
  assert.equal((await edits.edit(DIR, { kind: 'cancel', runId: 1 })).code, 'no-github-remote');
  setup(() => OK, { remotes: [] });
  assert.equal((await edits.downloadArtifact(DIR, { runId: 1, name: 'a', destDir: os.tmpdir() })).code, 'no-github-remote');
  assert.equal((await edits.saveLog(DIR, { runId: 1, filePath: path.join(os.tmpdir(), 'x.zip') })).code, 'no-github-remote');
});

test('an answer that is not JSON, or that names no run, leaves the result as it is', async () => {
  setup(() => ({ code: 0, stderr: '', stdout: '{not json' }));
  assert.deepEqual(await edits.edit(DIR, { kind: 'dispatch', workflowId: 11, ref: 'main' }), { ok: true, kind: 'dispatch', message: 'Workflow run was successfully requested.' });
  setup(() => ({ code: 0, stderr: '', stdout: JSON.stringify({ workflow_run_id: 5, html_url: 12 }) }));
  const result = await edits.edit(DIR, { kind: 'dispatch', workflowId: 11, ref: 'main' });
  assert.deepEqual([result.url, result.runId], [null, 5], 'a link that is not text is left out');
  setup(() => ({ code: 0, stderr: '', stdout: JSON.stringify({ workflow_run_id: 'no' }) }));
  assert.equal((await edits.edit(DIR, { kind: 'cancel', runId: 1 })).runId, undefined);
  assert.equal((await edits.edit(DIR, { kind: 'dispatch', workflowId: 11, ref: 'main' })).runId, undefined);
});

test('a run that GitHub cannot read yet is waited for, and a gh that fails while waiting counts as readable', async () => {
  const saved = { ...edits.RUN_WAIT };
  edits.RUN_WAIT.tries = 2;
  edits.RUN_WAIT.delayMs = 1;
  try {
    const dispatch = JSON.stringify({ workflow_run_id: 9 });
    setup((args) => (args.includes('--jq') ? { code: 1, stderr: 'Server Error (HTTP 500)', stdout: '' } : { code: 0, stderr: '', stdout: dispatch }));
    assert.equal((await edits.edit(DIR, { kind: 'dispatch', workflowId: 1, ref: 'main' })).runId, 9, 'another answer than a 404 stops the wait');
    setup((args) => {
      if (args.includes('--jq')) throw new Error('gh gone');
      return { code: 0, stderr: '', stdout: dispatch };
    });
    assert.equal((await edits.edit(DIR, { kind: 'dispatch', workflowId: 1, ref: 'main' })).runId, 9);
    setup((args) => (args.includes('--jq') ? { code: 1, stderr: null, stdout: '' } : { code: 0, stderr: '', stdout: dispatch }));
    assert.equal((await edits.edit(DIR, { kind: 'dispatch', workflowId: 1, ref: 'main' })).runId, 9, 'no stderr is not a 404');
    setup((args) => (args.includes('--jq') ? { code: 1, stderr: 'Not Found (HTTP 404)', stdout: '' } : { code: 0, stderr: '', stdout: dispatch }));
    assert.equal((await edits.edit(DIR, { kind: 'dispatch', workflowId: 1, ref: 'main' })).runId, undefined, 'a run that is never there is left out');
  } finally {
    Object.assign(edits.RUN_WAIT, saved);
  }
});

test("GitHub's refusals: a failure with no text, a 403 with and without a rate limit, a rejection with no error", () => {
  assert.deepEqual(edits.editFailure('cancel', { error: '' }), { error: '' });
  assert.deepEqual(edits.editFailure('cancel', { error: 'plain' }), { error: 'plain' });
  assert.equal(edits.editFailure('cancel', { error: 'HTTP 403 rate limit exceeded' }).code, undefined, 'a rate limit is not a refusal');
  assert.equal(edits.editFailure('cancel', { error: 'Resource not accessible by integration (HTTP 403)' }).error, 'Your account may not do this in this repository. (Resource not accessible by integration)');
  assert.equal(edits.editFailure('cancel', { error: ' (HTTP 403)' }).error, 'Your account may not do this in this repository. (GitHub said no)');
  assert.equal(edits.editFailure('cancel', { error: 'Must have admin rights to Repository.' }).error, 'Your account may not do this in this repository. (Must have admin rights to Repository.)');
  assert.equal(edits.editFailure('disable', { error: 'x', code: 'not-found' }).error, 'GitHub does not know this workflow any more, or your account cannot change it.');
  assert.equal(edits.editFailure('dispatch', { error: 'x', code: 'not-found' }).code, 'not-found');
  assert.equal(edits.editFailure('cancel', { error: 'x', code: 'not-found' }).error, 'GitHub no longer has it, or your account cannot change it. Refresh to see it as it is now.');
  assert.equal(edits.editFailure('cancel', { code: 'not-found' }).code, 'not-found');
});

const withTmp = async (t, body) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'actions-edits-cov-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  return body(tmp);
};

test('an artifact download that fails says why', (t) =>
  withTmp(t, async (tmp) => {
    setup(() => {
      throw new Error('timed out');
    });
    assert.deepEqual(await edits.downloadArtifact(DIR, { runId: 1, name: 'a', destDir: tmp }), { error: 'timed out', code: 'gh-failed' });
    setup(() => ({ code: 1, stderr: 'no artifact (HTTP 404)', stdout: '' }));
    assert.match((await edits.downloadArtifact(DIR, { runId: 1, name: 'a', destDir: tmp })).error, /may have expired/);
    assert.equal((await edits.downloadArtifact(DIR, { runId: 1, name: 'a'.repeat(256), destDir: tmp })).code, 'bad-request');
    assert.equal((await edits.downloadArtifact(DIR, { runId: 1, name: 'a', destDir: 7 })).code, 'bad-request');
    assert.equal((await edits.downloadArtifact(DIR)).code, 'bad-request');
  }));

test('the log of a job: refused ids, a failure of its own, and the truncated end', (t) =>
  withTmp(t, async (tmp) => {
    const file = path.join(tmp, 'job.txt');
    assert.equal((await edits.saveLog(DIR, { jobId: 'x', filePath: file })).code, 'bad-request');
    assert.equal((await edits.saveLog(DIR, { jobId: 3, filePath: 'relative.txt' })).code, 'bad-request');
    assert.equal((await edits.saveLog(DIR)).code, 'bad-request');
    setup(() => ({ code: 1, stderr: 'Not Found (HTTP 404)', stdout: '' }));
    assert.equal((await edits.saveLog(DIR, { jobId: 3, filePath: file })).ok, undefined);
    assert.equal(fs.existsSync(file), false, 'nothing is written for a log that was not read');
    setup(() => ({ code: 0, stderr: '', stdout: `${'x'.repeat(3 * 1024 * 1024)}\nend\n` }));
    assert.match((await edits.saveLog(DIR, { jobId: 3, filePath: file })).message, /Saved the end of the job's log/);
  }));

test('the log archive of a run: refused ids, attempts, failures and a missing archive', (t) =>
  withTmp(t, async (tmp) => {
    const file = path.join(tmp, 'logs.zip');
    assert.equal((await edits.saveLog(DIR, { runId: 'x', filePath: file })).code, 'bad-request');
    for (const attempt of [0, 101, 1.5, 'x']) assert.equal((await edits.saveLog(DIR, { runId: 1, attempt, filePath: file })).code, 'bad-request', String(attempt));
    const calls = setup(() => ({ code: 0, stderr: '', stdout: Buffer.from('zip') }));
    assert.equal((await edits.saveLog(DIR, { runId: 1, attempt: 100, filePath: file })).ok, true);
    assert.equal((await edits.saveLog(DIR, { runId: 1, attempt: null, filePath: file })).ok, true);
    assert.equal(calls[1].args.at(-1), 'repos/acme/widgets/actions/runs/1/logs', "no attempt: the run's own logs");
    setup(() => {
      throw new Error('timed out');
    });
    assert.deepEqual(await edits.saveLog(DIR, { runId: 1, filePath: file }), { error: 'timed out', code: 'gh-failed' });
    setup(() => ({ code: 1, stderr: 'Not Found (HTTP 404)', stdout: Buffer.from('') }));
    assert.equal((await edits.saveLog(DIR, { runId: 1, filePath: file })).code, 'not-found');
    setup(() => ({ code: 1, stderr: 'boom', stdout: 'text out' }));
    assert.equal((await edits.saveLog(DIR, { runId: 1, filePath: file })).code, 'gh-failed');
    setup(() => ({ code: 4, stderr: 'gh auth login required', stdout: Buffer.from('bytes') }));
    assert.equal((await edits.saveLog(DIR, { runId: 1, filePath: file })).code, 'gh-auth');
  }));

test('an artifact as the zip GitHub keeps: one file, or why there is none', (t) =>
  withTmp(t, async (tmp) => {
    const file = path.join(tmp, 'build.zip');
    const zip = Buffer.from([0x50, 0x4b]);
    const calls = setup(() => ({ code: 0, stderr: '', stdout: zip }));
    assert.deepEqual(await edits.saveArtifactZip(DIR, { artifactId: 7, filePath: file }), { ok: true, path: file, message: 'Saved the artifact.' });
    assert.deepEqual([...fs.readFileSync(file)], [...zip]);
    assert.equal(calls[0].args.at(-1), 'repos/acme/widgets/actions/artifacts/7/zip');
    assert.equal((await edits.saveArtifactZip(DIR, { artifactId: 'x', filePath: file })).code, 'bad-request');
    setup(() => {
      throw new Error('timed out');
    });
    assert.deepEqual(await edits.saveArtifactZip(DIR, { artifactId: 7, filePath: file }), { error: 'timed out', code: 'gh-failed' });
    setup(() => ({ code: 1, stderr: 'gone (HTTP 404)', stdout: Buffer.from('') }));
    assert.match((await edits.saveArtifactZip(DIR, { artifactId: 7, filePath: file })).error, /may have expired/);
    setup(() => OK, { remotes: [] });
    assert.equal((await edits.saveArtifactZip(DIR, { artifactId: 7, filePath: file })).code, 'no-github-remote');
  }));
