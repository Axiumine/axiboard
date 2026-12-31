// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The calibration of a reviewer (src/main/agents/trials/calibration.ts, samples.ts), over real git and a CLI that is
// made up: which commits are asked about, what goes to the CLI, and what stops it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { trialsWorld, commit, git, ended, claudeSaid, src } = require('./helpers/agent-trials-world');

const { samplesOf } = src('agents/trials/samples.ts');
const key = `ghp_${'a1B2'.repeat(9)}`;
const code = (n) => `export const over${n} = (a) => {\n  return a > ${n};\n};\n`;
const ISSUES = claudeSaid(JSON.stringify({ verdict: 'issues', findings: [{ file: 'src/limit1.js', line: 2, note: 'off by one' }] }));

/** A world whose repository has `count` commits a calibration can use. */
async function ready(count = 1) {
  const world = await trialsWorld();
  for (let n = 1; n <= count; n += 1) await commit(world.folder, { [`src/limit${n}.js`]: code(n) }, `limit ${n}`);
  return world;
}

const calibrate = async (world) => {
  await world.trials.calibrate(world.agent.id, 'p1', world.folder);
  await world.settled();
  return world.trials.overview(world.agent.id).calibration;
};

const rowsKept = (world) => world.database.prepare('SELECT COUNT(*) AS n FROM agent_trial_results').get().n;

test('each diff is asked about twice, with the planted error and as it is, and the score is told', async () => {
  const world = await ready();
  const asked = [];
  world.on.question = (spec) => {
    asked.push(spec.stdin);
    return asked.length === 1 ? ISSUES : claudeSaid('{"verdict":"pass","findings":[]}');
  };
  assert.deepEqual(await world.trials.calibrationPlan(world.agent.id, 'p1', world.folder), { cli: 'claude', model: '', questions: 2 });
  assert.equal(asked.length, 0);
  const done = await calibrate(world);
  assert.equal(done.state, 'done');
  assert.deepEqual([done.done, done.total], [2, 2]);
  assert.match(asked[0], /a >= 1/);
  assert.match(asked[1], /a > 1;/);
  assert.deepEqual(
    done.rows.map((row) => [row.subject, row.planted && row.planted.line, row.verdict, row.found]),
    [
      ['limit 1', 2, 'issues', true],
      ['limit 1', null, 'pass', false],
    ],
  );
  assert.deepEqual(world.notified, [['Cart fixer: 1 of 1 planted errors found', '0 false alarms on 1 clean diffs.', `${world.agent.id}/trials`]]);
});

test('no more than five commits are sampled, the latest first', async () => {
  const world = await ready(7);
  const samples = await samplesOf(git, world.folder);
  assert.deepEqual(
    samples.map((one) => one.subject),
    ['limit 7', 'limit 6', 'limit 5', 'limit 4', 'limit 3'],
  );
});

test('a file of secrets is never sent, a token in another file is masked, and a commit of secrets alone is skipped', async () => {
  const world = await ready(0);
  await commit(world.folder, { 'src/a.js': `${code(1)}export const token = '${key}';\n`, '.env': 'PASSWORD=hunter2hunter2\n' }, 'mixed');
  await commit(world.folder, { '.env': 'PASSWORD=another2secret2\n' }, 'secrets only');
  const samples = await samplesOf(git, world.folder);
  assert.deepEqual(
    samples.map((one) => one.subject),
    ['mixed'],
  );
  for (const text of [samples[0].diff, samples[0].planted.diff]) {
    assert.match(text, /src\/a\.js/);
    assert.doesNotMatch(text, /hunter2|\.env/);
    assert.equal(text.includes(key), false);
  }
});

test('a commit too long to review, or with no place for an error, is not used', async () => {
  const world = await ready(0);
  await commit(world.folder, { 'src/long.js': code(1).repeat(120) }, 'long');
  await commit(world.folder, { 'README.md': 'a > b\n' }, 'words');
  await assert.rejects(world.trials.calibrate(world.agent.id, 'p1', world.folder), /No recent commit/);
  assert.equal(world.trials.overview(world.agent.id).busyWith, null);
});

test('only the project’s folders are read, and only for an agent that may start', async () => {
  const world = await ready();
  const { id } = world.agent;
  await assert.rejects(world.trials.calibrate(id, 'p2', world.folder), /not one of the project’s/);
  await assert.rejects(world.trials.calibrationPlan(id, 'p1', world.home), /not one of the project’s/);
  world.disabled.add('claude');
  await assert.rejects(world.trials.calibrate(id, 'p1', world.folder), /turned off/);
  assert.equal(world.runs.length, 0);
});

test('an agent archived while the commits were read is not asked anything', async () => {
  const world = await ready();
  const starting = world.trials.calibrate(world.agent.id, 'p1', world.folder);
  world.agents.setStatus(world.agent.id, 'archived');
  await assert.rejects(starting, /archived/);
  assert.equal(world.runs.length, 0);
});

test('a folder detached while the commits were read is not asked about', async () => {
  const world = await ready();
  const starting = world.trials.calibrate(world.agent.id, 'p1', world.folder);
  world.folders.delete('p1');
  await assert.rejects(starting, /not one of the project’s/);
  assert.equal(world.runs.length, 0);
});

test('stopping it asks no more, keeps what was answered and tells nothing', async () => {
  const world = await ready(2);
  world.on.question = () => {
    if (world.of('question').length === 2) world.trials.stop();
    return world.of('question').length === 2 ? ended({ cancelled: true }) : claudeSaid('{"verdict":"pass"}');
  };
  const stopped = await calibrate(world);
  assert.equal(stopped.state, 'cancelled');
  assert.equal(stopped.rows.length, 1);
  assert.equal(world.of('question').length, 2);
  assert.deepEqual(world.notified, []);
});

test('nothing is kept of a calibration whose project is deleted while it runs', async () => {
  const world = await ready();
  world.on.question = () => {
    // What deleting the project does to its rows and folders.
    world.database.prepare('DELETE FROM agent_trial_runs').run();
    world.folders.delete('p1');
    return claudeSaid('{"verdict":"pass"}');
  };
  await world.trials.calibrate(world.agent.id, 'p1', world.folder);
  await world.settled();
  assert.equal(world.trials.overview(world.agent.id).calibration, null);
});

test('a stop that comes before the first question asks none', async () => {
  const world = await ready();
  await world.trials.calibrate(world.agent.id, 'p1', world.folder);
  world.trials.stop();
  await world.settled();
  assert.equal(world.trials.overview(world.agent.id).calibration.state, 'cancelled');
  assert.equal(rowsKept(world), 0);
});

test('a CLI that fails ends it as failed with its words', async () => {
  const world = await ready();
  world.on.question = () => ended({ code: 1, stderr: 'Error: rate limit' });
  const failed = await calibrate(world);
  assert.equal(failed.state, 'failed');
  assert.match(failed.error, /rate limit/);
  assert.deepEqual(world.notified, []);
});

test('an agent or a project deleted during it stops it, and nothing of it is kept', async () => {
  for (const gone of [(world) => world.agents.remove(world.agent.id), (world) => world.folders.delete('p1')]) {
    const world = await ready(2);
    world.on.question = () => {
      gone(world);
      return claudeSaid('{"verdict":"pass"}');
    };
    await world.trials.calibrate(world.agent.id, 'p1', world.folder);
    await world.settled();
    assert.equal(world.of('question').length, 1);
    assert.equal(rowsKept(world), 0);
    assert.deepEqual(world.notified, []);
    assert.ok(fs.existsSync(world.folder));
  }
});
