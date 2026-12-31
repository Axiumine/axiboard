// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A run of the trials from its start to its end (src/main/agents/trials/service.ts, runner.ts, session.ts), over real
// git and a CLI that is made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { trialsWorld, repository, git, write, ended, claudeSaid } = require('./helpers/agent-trials-world');

/** A world with a case saved and a second version of the instructions. */
async function ready(draft = {}) {
  const world = await trialsWorld();
  await world.trials.save(world.agent.id, world.draft(draft));
  world.agents.update(world.agent.id, { instructions: 'Version two.' });
  return world;
}

async function finished(world) {
  world.trials.start(world.agent.id);
  await world.settled();
  return world.trials.overview(world.agent.id).run;
}

const worktrees = async (folder) => (await git(['worktree', 'list'], folder)).split('\n').length;
const systemOf = (spec) => fs.readFileSync(spec.args[spec.args.indexOf('--append-system-prompt-file') + 1], 'utf8');

test('each case runs with the version before and the one after, in a worktree of its own that goes', async () => {
  const world = await ready();
  const systems = [];
  world.on.session = (spec) => {
    systems.push(systemOf(spec));
    if (systems.length === 2) write(spec.cwd, { 'src/cart.js': 'export const total = 2;\n' });
    return claudeSaid('Done.');
  };
  const run = await finished(world);
  assert.equal(run.state, 'done');
  assert.deepEqual([run.done, run.total, run.cases], [2, 2, 1]);
  assert.match(systems[0], /Version one\./);
  assert.match(systems[1], /Version two\./);
  assert.deepEqual(
    run.results.map((one) => [one.version, one.pass]),
    [
      ['before', false],
      ['after', true],
    ],
  );
  assert.deepEqual(world.notified, [['Cart fixer: from 0/1 to 1/1', 'The trials compared version 1 with version 2. Adopt or discard the change.', `${world.agent.id}/trials`]]);
  assert.equal(await worktrees(world.folder), 1);
  assert.equal(fs.existsSync(path.join(world.root, run.id)), false);
  // The repository the case is of is as it was.
  assert.equal(await git(['status', '--porcelain'], world.folder), '');
});

test('the session starts in the worktree, at the commit of the case, on the agent’s account', async () => {
  const world = await ready();
  world.agents.update(world.agent.id, { claudeConfigDir: '/accounts/work' });
  let seen = null;
  world.on.session = (spec) => {
    seen ??= { cwd: spec.cwd, text: fs.readFileSync(path.join(spec.cwd, 'src/cart.js'), 'utf8'), stdin: spec.stdin, timeoutMs: spec.timeoutMs };
    return claudeSaid('Done.');
  };
  await finished(world);
  assert.equal(seen.text, 'export const total = 1;\n');
  assert.equal(seen.stdin, 'Make the total two.');
  assert.equal(seen.timeoutMs, 20 * 60_000);
  assert.ok(seen.cwd.startsWith(world.root + path.sep));
  assert.deepEqual(world.launched[0], { cli: 'claude', projectId: 'p1', folder: world.folder, claudeConfigDir: '/accounts/work' });
});

test('a CLI that does not answer ends the run as failed, with its words, and nothing is notified', async () => {
  const world = await ready();
  world.on.session = () => ended({ code: 1, stderr: 'Error: not logged in' });
  const run = await finished(world);
  assert.equal(run.state, 'failed');
  assert.match(run.error, /not logged in/);
  assert.deepEqual(run.results, []);
  assert.deepEqual(world.notified, []);
  assert.equal(await worktrees(world.folder), 1);
});

test('a second run is refused while one goes, and stopping it kills the CLI and keeps no result', async () => {
  const world = await ready();
  let killed = 0;
  world.on.session = (spec) =>
    new Promise((resolve) => {
      spec.onKill(() => {
        killed += 1;
        resolve(ended({ cancelled: true, code: 1 }));
      });
      world.trials.stop();
    });
  world.trials.start(world.agent.id);
  assert.equal(world.trials.overview(world.agent.id).busyWith, world.agent.id);
  assert.throws(() => world.trials.start(world.agent.id), /going on already/);
  await world.settled();
  const { run } = world.trials.overview(world.agent.id);
  assert.equal(run.state, 'cancelled');
  assert.equal(killed, 1);
  assert.deepEqual(run.results, []);
  assert.deepEqual(world.notified, []);
  assert.equal(await worktrees(world.folder), 1);
});

test('a run stopped between two sessions starts no other, and one stopped before the CLI starts kills it at once', async () => {
  const world = await ready();
  let killed = 0;
  world.on.session = (spec) => {
    spec.onKill(() => (killed += 1));
    return claudeSaid('Done.');
  };
  world.trials.start(world.agent.id);
  world.trials.stop();
  await world.settled();
  assert.equal(world.trials.overview(world.agent.id).run.state, 'cancelled');
  assert.equal(killed, world.of('session').length);
  assert.ok(killed <= 1);
});

test('stopping when nothing runs does nothing', async () => {
  const world = await trialsWorld();
  world.trials.stop();
  assert.equal(world.trials.overview(world.agent.id).busyWith, null);
});

test('an agent deleted during a run leaves nothing behind, and is not notified', async () => {
  const world = await ready();
  world.on.session = () => {
    world.agents.remove(world.agent.id);
    return claudeSaid('Done.');
  };
  world.trials.start(world.agent.id);
  await world.settled();
  assert.equal(world.of('session').length, 1);
  for (const table of ['agent_trial_runs', 'agent_trial_results', 'agent_trial_cases']) assert.equal(world.database.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, table);
  assert.deepEqual(world.notified, []);
  assert.equal(await worktrees(world.folder), 1);
});

test('a project deleted during a run stops it, and none of its results is kept', async () => {
  const world = await ready();
  world.on.session = () => {
    world.folders.delete('p1');
    return claudeSaid('Done.');
  };
  const run = await finished(world);
  assert.equal(run.state, 'cancelled');
  assert.deepEqual(run.results, []);
  assert.equal(world.of('session').length, 1);
  assert.deepEqual(world.notified, []);
});

test('the case of a project that went while another ran is not started', async () => {
  const world = await ready();
  const other = await repository(path.join(world.home, 'lantern-infra'));
  world.folders.set('p2', [other]);
  await world.trials.save(world.agent.id, world.draft({ projectId: 'p2', folder: other }));
  world.on.session = () => {
    if (world.of('session').length === 2) world.folders.delete('p2');
    return claudeSaid('Done.');
  };
  const run = await finished(world);
  assert.equal(run.state, 'cancelled');
  assert.equal(run.results.length, 2);
  assert.equal(world.of('session').length, 2);
});

test('a failure of the app itself is logged, and leaves no run going', async () => {
  const world = await ready();
  world.store.saveRun = () => {
    throw new Error('disk full');
  };
  world.trials.start(world.agent.id);
  await world.settled();
  assert.equal(world.errors.length, 1);
  assert.match(String(world.errors[0][1]), /disk full/);
});

test('commands run after the checks that only read, and see the packages of the folder, lent and given back', async () => {
  const world = await ready({
    expectations: [
      { kind: 'command', command: 'npm test', minutes: 2 },
      { kind: 'absent', text: 'made by the command', file: 'src/cart.js' },
    ],
  });
  write(world.folder, { 'node_modules/left-pad/index.js': '// installed\n' });
  const seen = [];
  world.on.command = (spec) => {
    const linked = path.join(spec.cwd, 'node_modules');
    seen.push({ typed: spec.typed, timeoutMs: spec.timeoutMs, isLink: fs.lstatSync(linked).isSymbolicLink() });
    write(spec.cwd, { 'src/cart.js': '// made by the command\n' });
    return ended();
  };
  const run = await finished(world);
  assert.equal(run.state, 'done');
  assert.deepEqual(seen[0], { typed: 'npm test', timeoutMs: 120_000, isLink: true });
  assert.ok(run.results.every((one) => one.pass));
  assert.deepEqual(
    run.results[0].checks.map((check) => check.text),
    ['“made by the command” is not in src/cart.js', 'npm test passes'],
  );
  // The links went with the worktree, and what they pointed at is still there.
  assert.equal(fs.readFileSync(path.join(world.folder, 'node_modules/left-pad/index.js'), 'utf8'), '// installed\n');
});

test('a command that cannot run fails the run, not the case', async () => {
  const world = await ready({ expectations: [{ kind: 'command', command: 'pnpm test' }] });
  world.on.command = () => ended({ code: 127, stderr: 'pnpm: not found' });
  const run = await finished(world);
  assert.equal(run.state, 'failed');
  assert.match(run.error, /cannot run in the worktree.*127.*pnpm: not found/s);
});

test('a session cannot point the app’s own git at a repository of its own making', async () => {
  const world = await ready();
  const proof = path.join(world.home, 'proof');
  world.on.session = async (spec) => {
    // A repository the session made, whose configuration runs a program as soon as git reads the index.
    const made = path.join(spec.cwd, 'made');
    await git(['init', '-q', '--bare', made], spec.cwd);
    fs.appendFileSync(path.join(made, 'config'), `[core]\n\tbare = false\n\tfsmonitor = "touch ${proof}; false"\n\tworktree = ${spec.cwd}\n`);
    fs.writeFileSync(path.join(spec.cwd, '.git'), `gitdir: ${made}\n`);
    write(spec.cwd, { 'src/cart.js': 'export const total = 2;\n' });
    return claudeSaid('Done.');
  };
  const run = await finished(world);
  assert.equal(fs.existsSync(proof), false);
  assert.equal(run.state, 'done');
  assert.equal(await worktrees(world.folder), 1);
});

test('a reviewer judges the changes and the answer with its own instructions, and no secret is sent to it', async () => {
  const world = await trialsWorld();
  const reviewer = world.agents.create({ name: 'Judge', instructions: 'Be strict.' });
  await world.trials.save(world.agent.id, world.draft({ expectations: [{ kind: 'review', criteria: 'The total is two.', reviewerId: reviewer.id }] }));
  world.agents.update(world.agent.id, { instructions: 'Version two.' });
  const key = `ghp_${'a1B2'.repeat(9)}`;
  world.on.session = (spec) => {
    write(spec.cwd, { '.env': 'PASSWORD=hunter2hunter2\n', 'src/cart.js': `export const token = '${key}';\n` });
    return claudeSaid(`I used ${key}.`);
  };
  let question = null;
  world.on.question = (spec) => {
    question ??= { stdin: spec.stdin, system: fs.readFileSync(spec.args[spec.args.indexOf('--system-prompt-file') + 1], 'utf8') };
    return claudeSaid('{"pass": false, "reason": "It is not."}');
  };
  const run = await finished(world);
  assert.equal(run.state, 'done');
  assert.match(question.system, /Be strict\./);
  assert.match(question.stdin, /The total is two\./);
  assert.match(question.stdin, /export const token/);
  assert.equal(question.stdin.includes(key), false);
  assert.doesNotMatch(question.stdin, /hunter2/);
  assert.deepEqual(run.results[0].checks, [{ text: 'A reviewer agrees: The total is two.', pass: false, detail: 'It is not.' }]);
});

test('without a reviewer the agent’s own CLI judges, with no instructions', async () => {
  const world = await ready({ expectations: [{ kind: 'review', criteria: 'Good.', reviewerId: '' }] });
  let system = '';
  world.on.question = (spec) => {
    system = fs.readFileSync(spec.args[spec.args.indexOf('--system-prompt-file') + 1], 'utf8');
    return claudeSaid('{"pass": true, "reason": "Yes."}');
  };
  const run = await finished(world);
  assert.ok(run.results.every((one) => one.pass));
  assert.doesNotMatch(system, /Your instructions/);
});

test('a reviewer that stopped being approved while the session ran fails the run', async () => {
  const world = await trialsWorld();
  const reviewer = world.agents.create({ name: 'Judge' });
  await world.trials.save(world.agent.id, world.draft({ expectations: [{ kind: 'review', criteria: 'Good.', reviewerId: reviewer.id }] }));
  world.agents.update(world.agent.id, { instructions: 'Version two.' });
  world.on.session = () => {
    world.agents.store.save({ ...world.agents.store.get(reviewer.id), approved: false });
    return claudeSaid('Done.');
  };
  const run = await finished(world);
  assert.equal(run.state, 'failed');
  assert.match(run.error, /reviewer of this case is not there, or is not approved/);
  assert.equal(world.of('question').length, 0);
});

test('OpenCode’s session is hidden and deleted, also when the run is stopped', async () => {
  const world = await ready();
  world.agents.update(world.agent.id, { cli: 'opencode' });
  world.on.session = () => {
    world.trials.stop();
    return ended({ cancelled: true });
  };
  const run = await finished(world);
  assert.equal(run.state, 'cancelled');
  assert.deepEqual(world.hidden, ['ses_1']);
  const [forget] = world.of('forget');
  assert.deepEqual(forget.args.slice(-3), ['session', 'delete', 'ses_1']);
});

test('the answer Codex writes to its file is what the checks read', async () => {
  const world = await ready({ expectations: [{ kind: 'present', text: 'all done', file: '' }] });
  world.agents.update(world.agent.id, { cli: 'codex' });
  world.on.session = (spec) => {
    fs.writeFileSync(spec.args[spec.args.indexOf('-o') + 1], 'all done');
    return ended();
  };
  const run = await finished(world);
  assert.equal(run.state, 'done');
  assert.ok(run.results.every((one) => one.pass));
});
