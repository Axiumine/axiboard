// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/pipeline-detail.ts, pipeline-job.ts, pipeline-raw.ts: one pipeline with its stages, jobs, downstream
// pipelines, test summary and variables; one job and its log (answers shaped on GitLab 17's REST for a public project).
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fake = require('../testing/gitlab-fake');

const detail = require(srcPaths.file('src/main/gitlab/pipeline-detail'));
const jobs = require(srcPaths.file('src/main/gitlab/pipeline-job'));
const raw = require(srcPaths.file('src/main/gitlab/pipeline-raw'));
after(() => fake.uninstall());

const PIPELINE = {
  id: 77,
  iid: 12,
  project_id: 7,
  sha: 'a'.repeat(40),
  ref: 'main',
  status: 'running',
  source: 'push',
  tag: false,
  created_at: '2026-12-18T20:12:09.016Z',
  updated_at: '2026-12-18T20:21:45.243Z',
  started_at: '2026-12-18T20:12:10.500Z',
  finished_at: null,
  web_url: 'https://gitlab.com/acme/widgets/-/pipelines/77',
  user: { username: 'ann', name: 'Ann Lee', avatar_url: 'https://gitlab.com/a.png', web_url: 'https://gitlab.com/ann' },
};
const job = (id, [stage, name, status], extra = {}) => ({
  id,
  status,
  stage,
  name,
  ref: 'main',
  tag: false,
  coverage: null,
  allow_failure: false,
  created_at: '2026-12-18T20:12:09.129Z',
  started_at: '2026-12-18T20:20:55.067Z',
  finished_at: '2026-12-18T20:21:43.913Z',
  erased_at: null,
  duration: 48.8,
  queued_duration: 0.1,
  user: { username: 'ann', name: 'Ann Lee' },
  commit: { short_id: 'aaaaaaa', title: 'Fix the cart', author_name: 'Ann Lee', web_url: 'https://gitlab.com/acme/widgets/-/commit/a' },
  pipeline: { id: 77, ref: 'main', sha: 'a'.repeat(40), status: 'running' },
  web_url: `https://gitlab.com/acme/widgets/-/jobs/${id}`,
  artifacts_file: { filename: 'artifacts.zip', size: 292064 },
  artifacts: [
    { file_type: 'archive', size: 292064, filename: 'artifacts.zip', file_format: 'zip' },
    { file_type: 'trace', size: 607405, filename: 'job.log', file_format: null },
  ],
  runner: { id: 55, description: 'saas-linux-medium', is_shared: true, online: true },
  artifacts_expire_at: '2026-12-25T20:21:42.873Z',
  tag_list: ['saas', 3],
  ...extra,
});
const JOBS = [job(103, ['deploy', 'ship', 'manual']), job(101, ['build', 'compile', 'success']), job(102, ['test', 'unit', 'failed'], { allow_failure: true }), job(104, ['test', 'lint', 'running'])];
const NO_DOWNSTREAM = job(106, ['deploy', 'trigger-later', 'created'], { downstream_pipeline: null });
const BRIDGE = job(105, ['deploy', 'trigger-docs', 'running'], { downstream_pipeline: { id: 900, project_id: 8, status: 'running', ref: 'main', sha: 'b'.repeat(40), web_url: 'https://gitlab.com/acme/docs/-/pipelines/900' }, artifacts: [], artifacts_file: undefined, runner: null });

const STAGES = { stdout: JSON.stringify({ data: { project: { pipeline: { stages: { nodes: [{ name: 'build' }, { name: 'test' }, { name: 'deploy' }, { name: 'never-run' }] } } } } }), stderr: '', code: 0 };

function gitlab(extra = {}) {
  return fake.install((endpoint) => {
    if (extra[endpoint]) return extra[endpoint];
    if (endpoint === 'graphql') return STAGES;
    if (endpoint === '/pipelines/77') return fake.json(PIPELINE);
    if (endpoint.startsWith('/pipelines/77/jobs')) return fake.json(JOBS);
    if (endpoint.startsWith('/pipelines/77/bridges')) return fake.json([BRIDGE, NO_DOWNSTREAM, { nope: 1 }]);
    if (endpoint === '/pipelines/77/test_report_summary') return fake.json({ total: { time: 1.5, count: 10, success: 7, failed: 2, skipped: 1, error: 0 }, test_suites: [] });
    if (endpoint === '/pipelines/77/variables')
      return fake.json([
        { key: 'DEPLOY_ENV', value: 'prod', variable_type: 'env_var' },
        { key: 'TOKEN', value: 'secret', variable_type: 'file' },
        { key: 'NOTE', value: 'x' },
      ]);
    if (endpoint.startsWith('/variables'))
      return fake.json([
        { key: 'TOKEN', masked: true, protected: false },
        { key: 'OTHER', masked: false, protected: true },
        { key: 'FREE', masked: false, protected: false },
      ]);
    return null;
  });
}

test('a pipeline comes with its jobs in their stages in the order they were made, bridges and downstream pipelines included', async () => {
  gitlab();
  const result = await detail.detail('/code/widgets', { pipelineId: 77 });
  assert.equal(result.ok, true);
  assert.deepEqual([result.pipeline.id, result.pipeline.status, result.pipeline.user.username], [77, 'running', 'ann']);
  assert.deepEqual(
    result.stages.map((s) => [s.name, s.status, s.jobs.map((j) => j.name)]),
    [
      ['build', 'success', ['compile']],
      ['test', 'running', ['unit', 'lint']],
      ['deploy', 'running', ['ship', 'trigger-docs', 'trigger-later']],
    ],
  );
  const bridge = result.stages[2].jobs[1];
  assert.deepEqual([bridge.downstream.id, bridge.downstream.projectId, bridge.downstream.webUrl], [900, 8, 'https://gitlab.com/acme/docs/-/pipelines/900']);
  const compile = result.stages[0].jobs[0];
  assert.deepEqual([compile.duration, compile.runner, compile.hasArchive, compile.artifacts.map((a) => a.fileType), compile.tags, compile.downstream], [48.8, { id: 55, description: 'saas-linux-medium', shared: true, online: true }, true, ['archive'], ['saas'], null]);
  assert.equal(bridge.runner, null);
  assert.equal(result.stages[2].jobs[2].downstream, null, 'a bridge that started nothing yet');
  assert.equal(bridge.hasArchive, false);
  assert.deepEqual(result.summary, { total: 10, success: 7, failed: 2, skipped: 1, error: 0, time: 1.5 });
});

test('the stages follow the order the pipeline has them, and the order their jobs were made in when GitLab will not say', async () => {
  const names = (result) => result.stages.map((stage) => stage.name);
  const calls = gitlab({ graphql: { stdout: JSON.stringify({ data: { project: { pipeline: { stages: { nodes: [{ name: 'deploy' }, { name: 'build' }, {}] } } } } }), stderr: '', code: 0 } });
  assert.deepEqual(names(await detail.detail('/code/widgets', { pipelineId: 77 })), ['deploy', 'build', 'test'], 'what the pipeline lists first, then the rest by their jobs');
  const asked = JSON.parse(calls.find((c) => c.args[1] === 'graphql').input);
  assert.deepEqual(asked.variables, { path: 'acme/widgets', iid: '12' });
  gitlab({ graphql: fake.failure(403, '403 Forbidden') });
  assert.deepEqual(names(await detail.detail('/code/widgets', { pipelineId: 77 })), ['build', 'test', 'deploy']);
  for (const data of [{ project: null }, { project: { pipeline: null } }, { project: { pipeline: { stages: null } } }, {}]) {
    gitlab({ graphql: { stdout: JSON.stringify({ data }), stderr: '', code: 0 } });
    assert.deepEqual(names(await detail.detail('/code/widgets', { pipelineId: 77 })), ['build', 'test', 'deploy'], JSON.stringify(data));
  }
  const noIid = gitlab({ '/pipelines/77': fake.json({ ...PIPELINE, iid: null }) });
  assert.deepEqual(names(await detail.detail('/code/widgets', { pipelineId: 77 })), ['build', 'test', 'deploy']);
  assert.equal(
    noIid.some((c) => c.args[1] === 'graphql'),
    false,
    'a pipeline with no iid is not asked about',
  );
});

test('the value of a variable is sent only when the project does not hide it, and not at all when that cannot be told', async () => {
  gitlab();
  const result = await detail.detail('/code/widgets', { pipelineId: 77 });
  assert.deepEqual(result.variables, [
    { key: 'DEPLOY_ENV', type: 'env_var', value: 'prod' },
    { key: 'TOKEN', type: 'file', value: null },
    { key: 'NOTE', type: 'env_var', value: 'x' },
  ]);
  gitlab({ '/variables?per_page=100&page=1': fake.failure(403, '403 Forbidden') });
  const hidden = await detail.detail('/code/widgets', { pipelineId: 77 });
  assert.deepEqual(
    hidden.variables.map((v) => v.value),
    [null, null, null],
  );
});

test('what a tier or a role does not give is left out, and a stage tells its worst state', async () => {
  gitlab({
    '/pipelines/77/test_report_summary': fake.failure(404, '404 Not Found'),
    '/pipelines/77/variables': fake.failure(403, '403 Forbidden'),
    '/pipelines/77/bridges?per_page=100&page=1': fake.failure(404, '404 Not Found'),
  });
  const result = await detail.detail('/code/widgets', { pipelineId: 77 });
  assert.deepEqual([result.summary, result.variables, result.stages.length], [null, null, 3]);
  assert.equal(result.stages[2].jobs.length, 1, 'no bridges, no bridge cards');
  gitlab({ '/pipelines/77/test_report_summary': fake.json({ total: { count: 0 } }) });
  assert.equal((await detail.detail('/code/widgets', { pipelineId: 77 })).summary, null, 'no tests, no summary');
  gitlab({ '/pipelines/77/test_report_summary': fake.json({ total: { count: 3 } }) });
  assert.deepEqual((await detail.detail('/code/widgets', { pipelineId: 77 })).summary, { total: 3, success: 0, failed: 0, skipped: 0, error: 0, time: null });
  const s = (status, allowFailure = false) => ({ status, allowFailure });
  assert.deepEqual([[s('failed')], [s('failed', true)], [s('success'), s('skipped')], [s('skipped')], [s('canceled'), s('success')], [s('weird')], []].map(detail.stageStatus), ['failed', 'success', 'success', 'skipped', 'canceled', 'weird', 'created']);
});

test('a pipeline that is not a pipeline, a failure of GitLab and the jobs failing are answered in words', async () => {
  gitlab();
  assert.deepEqual(await detail.detail('/code/widgets', { pipelineId: 'x' }), { error: 'Not a pipeline', code: 'bad-request' });
  assert.equal((await detail.detail('/code/widgets', { pipelineId: 78 })).code, 'not-found');
  gitlab({ '/pipelines/77': fake.json([]) });
  assert.equal((await detail.detail('/code/widgets', { pipelineId: 77 })).code, 'glab-failed');
  gitlab({ '/pipelines/77/jobs?per_page=100&page=1': fake.failure(500, '500 Internal Server Error') });
  assert.equal((await detail.detail('/code/widgets', { pipelineId: 77 })).code, 'glab-failed');
  fake.install(() => null, { remotes: [] });
  assert.equal((await detail.detail('/code/widgets', { pipelineId: 77 })).code, 'no-remote');
});

test('one job, with its commit and pipeline, and a job that is none', async () => {
  const answers = { '/jobs/101': fake.json(JOBS[1]), '/jobs/102': fake.json({ id: 102, commit: {}, pipeline: {} }), '/jobs/103': fake.json({ no: 'id' }) };
  fake.install((endpoint) => answers[endpoint] ?? null);
  const result = await jobs.jobDetail('/code/widgets', { jobId: 101 });
  assert.deepEqual([result.job.name, result.job.pipelineId, result.commit, result.pipeline], ['compile', 77, { shortId: 'aaaaaaa', title: 'Fix the cart', author: 'Ann Lee', webUrl: 'https://gitlab.com/acme/widgets/-/commit/a' }, { id: 77, ref: 'main', sha: 'a'.repeat(40), status: 'running' }]);
  const bare = await jobs.jobDetail('/code/widgets', { jobId: 102 });
  assert.deepEqual([bare.job.status, bare.job.runner, bare.job.user, bare.commit, bare.pipeline], ['', null, null, null, null]);
  assert.equal((await jobs.jobDetail('/code/widgets', { jobId: 103 })).code, 'glab-failed');
  assert.equal((await jobs.jobDetail('/code/widgets', { jobId: 9 })).code, 'not-found');
  assert.equal((await jobs.jobDetail('/code/widgets', { jobId: '1' })).code, 'bad-request');
  assert.equal((await jobs.jobDetail('/code/widgets')).code, 'bad-request');
  fake.install(() => null, { remotes: [] });
  assert.equal((await jobs.jobDetail('/code/widgets', { jobId: 101 })).code, 'no-remote');
  assert.equal(jobs.normalizeJob({ status: 'x' }), null);
});

test('a log is asked as bytes, kept whole up to 2 MB, and cut at a line after that', async () => {
  const bytes = Buffer.from('section_start:1:step\r\u001b[0K\u001b[32;1mRunning\u001b[0;m\nline 2\n', 'utf8');
  const answers = {
    '/jobs/101/trace': { stdout: '', stderr: '', code: 0, data: bytes },
    '/jobs/102/trace': fake.failure(404, '404 Not Found'),
    '/jobs/103/trace': fake.failure(403, '403 Forbidden'),
    '/jobs/104/trace': { stdout: '', stderr: '', code: 0 },
  };
  const calls = fake.install((endpoint) => answers[endpoint] ?? null);
  const log = await jobs.jobLog('/code/widgets', { jobId: 101 });
  assert.deepEqual([log.ok, log.text, log.truncated], [true, bytes.toString('utf8'), false]);
  const call = calls.find((c) => c.args[1].endsWith('/trace'));
  assert.deepEqual([call.args, call.binary], [['api', 'projects/acme%2Fwidgets/jobs/101/trace', '--hostname', 'gitlab.com'], true]);
  assert.deepEqual(await jobs.jobLog('/code/widgets', { jobId: 102 }), { error: 'GitLab has no log for this job: it has not started yet, or its log was erased.', code: 'not-found' });
  assert.equal((await jobs.jobLog('/code/widgets', { jobId: 103 })).code, 'forbidden');
  assert.deepEqual([(await jobs.jobLog('/code/widgets', { jobId: 104 })).text, (await jobs.jobLog('/code/widgets', { jobId: 'x' })).code], ['', 'bad-request']);
  assert.deepEqual(jobs.keepEnd(Buffer.from('aaaa\nbbbb\ncccc\n'), 8), { text: 'cccc\n', truncated: true });
  assert.deepEqual(jobs.keepEnd(Buffer.from('xxxxxxxxxxxx'), 5), { text: 'xxxxx', truncated: true }, 'no line to cut at: what is left');
  assert.equal(jobs.LOG_KEEP_BYTES, 2 * 1024 * 1024);
  fake.install(() => null, { remotes: [] });
  assert.equal((await jobs.jobLog('/code/widgets', { jobId: 101 })).code, 'no-remote');
});

test('raw answers: a request that is not allowed is not sent, glab missing is a failure, glab failing keeps its words', async () => {
  const calls = fake.install(() => null);
  const refused = { error: 'This is not a request the app sends to GitLab.', code: 'glab-failed' };
  assert.deepEqual(await raw.getBytes({ host: '-evil' }, 'projects/1', 1000), refused);
  assert.deepEqual(await raw.getBytes({ host: 'gitlab.com' }, '../x', 1000), refused);
  assert.equal(calls.length, 0);
  const glab = require(srcPaths.file('src/main/gitlab/glab'));
  glab.init({
    runGlab: async () => {
      throw Object.assign(new Error('x'), { code: 'glab-missing' });
    },
  });
  assert.equal((await raw.getBytes({ host: 'gitlab.com' }, 'projects/1', 1000)).code, 'glab-missing');
});

test('raw answers on a host with a port name it in GITLAB_HOST, as glab refuses --hostname host:port', async () => {
  const calls = fake.install(() => ({ stdout: '', stderr: '', code: 0, data: Buffer.from('log') }));
  const answer = await raw.getBytes({ host: 'localhost:8929' }, 'projects/1/jobs/5/trace', 1000);
  assert.equal(answer.ok, true);
  assert.deepEqual([calls[0].args, calls[0].env], [['api', 'projects/1/jobs/5/trace'], { GITLAB_HOST: 'localhost:8929' }]);
});

test('a log from a runner that stamps its lines is shown without the stamps, and keeps its colours and sections', async () => {
  const stamped = '2026-12-19T11:13:17.104385Z 00O Running with gitlab-runner\n' + '2026-12-19T11:13:17.438195Z 00O+section_start:1797678755:step_script\r\u001b[0K\n' + '2026-12-19T11:13:17.737289Z 01O \u001b[32;1m$ echo hi\u001b[0;m\n' + '2026-12-19T11:13:17.737290Z 02E oops\n' + 'a line with no stamp\n';
  fake.install((endpoint) => (endpoint === '/jobs/101/trace' ? { stdout: '', stderr: '', code: 0, data: Buffer.from(stamped, 'utf8') } : null));
  const log = await jobs.jobLog('/code/widgets', { jobId: 101 });
  assert.equal(log.text, 'Running with gitlab-runner\nsection_start:1797678755:step_script\r\u001b[0K\n\u001b[32;1m$ echo hi\u001b[0;m\noops\na line with no stamp\n');
  assert.equal(jobs.withoutStamps('2026-12-19T11:13:17Z 7fE x'), 'x', 'a stamp with no fraction, another stream number');
  assert.equal(jobs.withoutStamps('not a stamp 00O x'), 'not a stamp 00O x');
});
