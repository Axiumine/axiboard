// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/pipeline-edits.ts: every change the Pipelines view makes (the check of each kind's fields, the REST
// call it makes, the body on stdin), and GitLab's refusals in words. The fake GitLab answers only what is sent to it.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fake = require('../testing/gitlab-fake');

const edits = require(srcPaths.file('src/main/gitlab/pipeline-edits'));
after(() => fake.uninstall());

/** A fake GitLab that answers every write with `reply`; the calls come back. */
function writes(reply = fake.json({ id: 900, web_url: 'https://gitlab.com/acme/widgets/-/pipelines/900' }, {}, '201 Created')) {
  return fake.install(() => reply);
}
const lastWrite = (calls) => {
  const c = calls.at(-1);
  return { method: c.args[c.args.indexOf('-X') + 1], endpoint: c.args[1], body: c.input === null ? null : JSON.parse(c.input) };
};

test('a pipeline runs on a ref with variables, and the answer says which pipeline it made', async () => {
  const calls = writes();
  const result = await edits.edit('/code/widgets', {
    kind: 'run',
    ref: 'main',
    variables: [
      { key: 'DEPLOY_ENV', value: 'staging' },
      { key: 'CERT', value: '-----', variableType: 'file' },
    ],
  });
  assert.deepEqual(result, { ok: true, kind: 'run', message: 'A pipeline is running on main.', pipelineId: 900, url: 'https://gitlab.com/acme/widgets/-/pipelines/900' });
  assert.deepEqual(lastWrite(calls), {
    method: 'POST',
    endpoint: 'projects/acme%2Fwidgets/pipeline',
    body: {
      ref: 'main',
      variables: [
        { key: 'DEPLOY_ENV', value: 'staging', variable_type: 'env_var' },
        { key: 'CERT', value: '-----', variable_type: 'file' },
      ],
    },
  });
  await edits.edit('/code/widgets', { kind: 'run', ref: 'v1.0.0' });
  assert.deepEqual(lastWrite(calls).body, { ref: 'v1.0.0', variables: [] });
  const none = writes(fake.json({}));
  assert.deepEqual(await edits.edit('/code/widgets', { kind: 'run', ref: 'main' }), { ok: true, kind: 'run', message: 'A pipeline is running on main.' });
  assert.equal(none.length > 0, true);
});

test('retry, cancel and delete of a pipeline, retry, cancel, play, erase and artifact delete of a job', async () => {
  const calls = writes();
  const cases = [
    [{ kind: 'retry-pipeline', pipelineId: 5 }, 'POST', '/pipelines/5/retry', 'Retrying the failed jobs of the pipeline.'],
    [{ kind: 'cancel-pipeline', pipelineId: 5 }, 'POST', '/pipelines/5/cancel', 'Cancelling the pipeline.'],
    [{ kind: 'delete-pipeline', pipelineId: 5 }, 'DELETE', '/pipelines/5', 'The pipeline is deleted.'],
    [{ kind: 'retry-job', jobId: 8 }, 'POST', '/jobs/8/retry', 'Running the job again.'],
    [{ kind: 'cancel-job', jobId: 8 }, 'POST', '/jobs/8/cancel', 'Cancelling the job.'],
    [{ kind: 'erase-job', jobId: 8 }, 'POST', '/jobs/8/erase', "The job's log and artifacts are erased."],
    [{ kind: 'delete-artifacts', jobId: 8 }, 'DELETE', '/jobs/8/artifacts', "The job's artifacts are deleted."],
    [{ kind: 'play-job', jobId: 8 }, 'POST', '/jobs/8/play', 'Running the job.'],
  ];
  for (const [params, method, endpoint, message] of cases) {
    const result = await edits.edit('/code/widgets', params);
    assert.equal(result.message, message, params.kind);
    assert.deepEqual(lastWrite(calls), { method, endpoint: `projects/acme%2Fwidgets${endpoint}`, body: null }, params.kind);
  }
  const retried = await edits.edit('/code/widgets', { kind: 'retry-job', jobId: 8 });
  assert.deepEqual([retried.jobId, retried.pipelineId, retried.url], [900, undefined, 'https://gitlab.com/acme/widgets/-/pipelines/900']);
  await edits.edit('/code/widgets', { kind: 'play-job', jobId: 8, variables: [{ key: 'A', value: '1' }] });
  assert.deepEqual(lastWrite(calls).body, { job_variables_attributes: [{ key: 'A', value: '1' }] });
  await edits.edit('/code/widgets', { kind: 'play-job', jobId: 8, variables: [] });
  assert.equal(lastWrite(calls).body, null);
});

test('the schedules: make, change, run, take over, delete; and an environment stops', async () => {
  const calls = writes();
  const made = await edits.edit('/code/widgets', { kind: 'schedule-create', description: 'Nightly', ref: 'main', cron: '0 1 * * *', timezone: 'Europe/Rome', active: true });
  assert.equal(made.message, 'The schedule is made.');
  assert.deepEqual(lastWrite(calls), { method: 'POST', endpoint: 'projects/acme%2Fwidgets/pipeline_schedules', body: { description: 'Nightly', ref: 'main', cron: '0 1 * * *', cron_timezone: 'Europe/Rome', active: true } });
  await edits.edit('/code/widgets', { kind: 'schedule-create', description: 'Weekly', ref: 'main', cron: '0 2 * * 0' });
  assert.deepEqual(lastWrite(calls).body, { description: 'Weekly', ref: 'main', cron: '0 2 * * 0' });
  await edits.edit('/code/widgets', { kind: 'schedule-edit', scheduleId: 4, active: false });
  assert.deepEqual(lastWrite(calls), { method: 'PUT', endpoint: 'projects/acme%2Fwidgets/pipeline_schedules/4', body: { active: false } });
  assert.equal((await edits.edit('/code/widgets', { kind: 'schedule-edit', scheduleId: 4 })).error, 'Nothing to change in the schedule');
  await edits.edit('/code/widgets', { kind: 'schedule-edit', scheduleId: 4, description: 'New', ref: 'dev', cron: '5 4 * * *', timezone: 'UTC' });
  assert.deepEqual(lastWrite(calls).body, { description: 'New', ref: 'dev', cron: '5 4 * * *', cron_timezone: 'UTC' });
  for (const [kind, method, tail, message] of [
    ['schedule-take-ownership', 'POST', '/take_ownership', 'The schedule is yours now.'],
    ['schedule-run', 'POST', '/play', 'The schedule runs now.'],
    ['schedule-delete', 'DELETE', '', 'The schedule is deleted.'],
  ]) {
    assert.equal((await edits.edit('/code/widgets', { kind, scheduleId: 4 })).message, message);
    assert.deepEqual(lastWrite(calls), { method, endpoint: `projects/acme%2Fwidgets/pipeline_schedules/4${tail}`, body: null }, kind);
  }
  assert.equal((await edits.edit('/code/widgets', { kind: 'environment-stop', environmentId: 9 })).message, 'Stopping the environment.');
  assert.deepEqual(lastWrite(calls), { method: 'POST', endpoint: 'projects/acme%2Fwidgets/environments/9/stop', body: null });
  await edits.edit('/code/widgets', { kind: 'environment-stop', environmentId: 9, force: true });
  assert.deepEqual(lastWrite(calls).body, { force: true });
});

test('what is not a valid change is refused before GitLab hears of it', async () => {
  const calls = writes();
  const bad = [
    [null, 'Nothing to change'],
    [[], 'Nothing to change'],
    [{ kind: 'nope' }, 'Unknown Pipelines change: nope'],
    [{ kind: 'constructor' }, 'Unknown Pipelines change: constructor'],
    [{ kind: 'run' }, 'A run change needs ref'],
    [{ kind: 'run', ref: '--evil' }, 'Not a valid ref'],
    [{ kind: 'run', ref: 'main', extra: 1 }, 'A run change takes no extra'],
    [{ kind: 'run', ref: 'main', variables: [{ key: '1bad', value: 'x' }] }, 'Not a valid variables'],
    [{ kind: 'run', ref: 'main', variables: [{ key: 'A', value: 5 }] }, 'Not a valid variables'],
    [{ kind: 'run', ref: 'main', variables: [{ key: 'A', value: 'x', variableType: 'secret' }] }, 'Not a valid variables'],
    [
      {
        kind: 'run',
        ref: 'main',
        variables: [
          { key: 'A', value: 'x' },
          { key: 'A', value: 'y' },
        ],
      },
      'Not a valid variables',
    ],
    [{ kind: 'run', ref: 'main', variables: 'A=1' }, 'Not a valid variables'],
    [{ kind: 'run', ref: 'main', variables: Array.from({ length: 51 }, (_, i) => ({ key: `K${i}`, value: '' })) }, 'Not a valid variables'],
    [{ kind: 'retry-job', jobId: 0 }, 'Not a valid jobId'],
    [{ kind: 'retry-job', jobId: '8' }, 'Not a valid jobId'],
    [{ kind: 'cancel-pipeline' }, 'A cancel-pipeline change needs pipelineId'],
    [{ kind: 'schedule-create', description: ' ', ref: 'main', cron: '0 1 * * *' }, 'Not a valid description'],
    [{ kind: 'schedule-create', description: 'x', ref: 'main', cron: 'daily' }, 'Not a valid cron'],
    [{ kind: 'schedule-create', description: 'x', ref: 'main', cron: '0 1 * *' }, 'Not a valid cron'],
    [{ kind: 'schedule-create', description: 'x', ref: 'main', cron: '0 1 * * *', timezone: '../x' }, 'Not a valid timezone'],
    [{ kind: 'schedule-create', description: 'x', ref: 'main' }, 'A schedule-create change needs cron'],
    [{ kind: 'schedule-edit', scheduleId: 1, active: 'yes' }, 'Not a valid active'],
    [{ kind: 'environment-stop', environmentId: 1, force: 'y' }, 'Not a valid force'],
  ];
  for (const [params, error] of bad) assert.deepEqual(await edits.edit('/code/widgets', params), { error, code: 'bad-request' }, JSON.stringify(params));
  assert.equal(calls.length, 0, 'nothing was sent');
});

test('GitLab refusing is said in words: gone, not allowed, changed meanwhile, or as GitLab words it', async () => {
  writes(fake.failure(404, '404 Not Found'));
  assert.deepEqual(await edits.edit('/code/widgets', { kind: 'cancel-job', jobId: 8 }), { error: 'GitLab no longer has it, or your account cannot change it. Refresh to see it as it is now.', code: 'not-found' });
  writes(fake.failure(403, '403 Forbidden'));
  assert.equal((await edits.edit('/code/widgets', { kind: 'delete-pipeline', pipelineId: 5 })).code, 'forbidden');
  for (const message of ['400 Bad request - Unplayable Job', '400 Job is not retryable', 'Cannot be retried', 'job is not cancelable', 'The pipeline has already finished']) {
    writes(fake.failure(400, message));
    assert.deepEqual(await edits.edit('/code/widgets', { kind: 'play-job', jobId: 8 }), { error: 'The state of it changed meanwhile, so that cannot be done now. Refresh to see it as it is now.', code: 'conflict' }, message);
  }
  writes(fake.failure(400, '400 ref is invalid'));
  assert.equal((await edits.edit('/code/widgets', { kind: 'run', ref: 'x' })).error, '400 ref is invalid (HTTP 400)');
  fake.install(() => null, { remotes: [] });
  assert.equal((await edits.edit('/code/widgets', { kind: 'run', ref: 'x' })).code, 'no-remote');
});
