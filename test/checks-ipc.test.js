// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The channels of the checks without a model (src/main/checks/ipc.ts): which repository is looked at, what is typed in
// a session, one proof at a time and its stop, and what a window may not ask.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { write, repository } = require('./helpers/checks-repo');
const { proofDeps, read, textAt } = require('./helpers/checks-proof');

const { registerChecks } = require(paths.file('src/main/checks/ipc.ts'));
const { paste } = require(paths.file('shared/src/chat/answer-keys.ts'));

const report = (more = {}) => ({ base: { ref: 'main', commit: 'abc' }, risks: [], weakened: [], removedTests: [], testFiles: [], isPartial: false, ...more });
const branch = (more = {}, changes = []) => ({ root: '/r', report: report(more), changes });
const WEAK = { weakened: [{ file: 'test/a.test.js', kind: 'asserts', what: 'removed 1 assert' }] };

function setup(more = {}) {
  const handlers = new Map();
  const typed = [];
  const deps = {
    check: async () => branch(),
    folderOf: (id) => (id === 's1' ? '/r' : null),
    repositoriesOf: () => ['/r'],
    proof: proofDeps(() => ({})).deps,
    draft: async (id, text) => {
      typed.push([id, paste(text)]);
      return 'put';
    },
    fileSessions: (file) => [{ file }],
    experience: (id) => ({ [id]: 1 }),
    conflicts: () => ({ s1: [] }),
    ...more,
  };
  const stop = registerChecks({ handle: (channel, run) => handlers.set(channel, run) }, deps);
  return { invoke: (channel, ...args) => handlers.get(channel)({}, ...args), typed, stop };
}

test('what a window sends that is not a session, a way or a file is refused with why', async () => {
  const { invoke } = setup();
  for (const id of [undefined, 7, '', 'x'.repeat(501)]) assert.deepEqual(await invoke('get-branch-report', id), { error: 'This is not a valid request.' });
  assert.deepEqual(await invoke('get-branch-report', 'shell'), { error: 'This session has no folder to check.' });
  assert.deepEqual(await invoke('draft-branch-findings', 's1', 'send'), { error: 'This is not a way to insert.' });
  assert.deepEqual(await invoke('get-file-sessions', 'relative/a.js'), { error: 'This is not a file.' });
  assert.deepEqual(await invoke('get-file-sessions', 'x'.repeat(4001)), { error: 'This is not a valid request.' });
  assert.deepEqual(await invoke('get-agent-experience', null), { error: 'This is not a valid request.' });
});

test('files, experience and conflicts are answered from what was given, the path made plain', async () => {
  const { invoke } = setup();
  assert.deepEqual(await invoke('get-file-sessions', '/r/src/../a.js'), [{ file: '/r/a.js' }]);
  assert.deepEqual(await invoke('get-agent-experience', 's1'), { s1: 1 });
  assert.deepEqual(await invoke('get-file-conflicts'), { s1: [] });
});

test('of the repositories of a session the one with the most to say is reported, unless one is asked for', async () => {
  const reads = { '/quiet': branch(), '/changed': branch({}, [{ status: 'M', path: 'a' }]), '/weak': branch(WEAK), '/risky': branch({ risks: [{}] }), '/tests': branch({ testFiles: ['t'] }), '/gone': branch({ removedTests: ['t'] }) };
  const asked = [];
  const only = (...names) =>
    setup({
      repositoriesOf: () => names,
      check: async (folder) => {
        asked.push(folder);
        return reads[folder];
      },
    });
  for (const loud of ['/weak', '/risky', '/tests', '/gone']) {
    const found = await only('/quiet', '/changed', loud).invoke('get-branch-report', 's1');
    assert.equal(found.repository, loud);
    assert.deepEqual(found.repositories, ['/quiet', '/changed', loud]);
  }
  assert.equal((await only('/quiet', '/changed').invoke('get-branch-report', 's1')).repository, '/changed');
  assert.equal((await only('/quiet', '/weak').invoke('get-branch-report', 's1', '/quiet')).repository, '/quiet');
  // A folder that is none of the session's is not read.
  asked.length = 0;
  assert.equal((await only('/quiet').invoke('get-branch-report', 's1', '/elsewhere')).repository, '/quiet');
  assert.deepEqual(asked, ['/quiet']);
});

test('a repository that cannot be read is passed over; with none read the first error is said', async () => {
  const check = async (folder) => {
    if (folder === '/ok') return branch();
    throw new Error(`cannot read ${folder}`);
  };
  const some = setup({ check, repositoriesOf: () => ['/a', '/ok'] });
  assert.equal((await some.invoke('get-branch-report', 's1')).repository, '/ok');
  const none = setup({ check, repositoriesOf: () => ['/a', '/b'] });
  assert.deepEqual(await none.invoke('get-branch-report', 's1'), { error: 'cannot read /a' });
  const outside = setup({ repositoriesOf: () => [] });
  assert.deepEqual(await outside.invoke('get-branch-report', 's1'), { error: 'This session does not work in a git repository.' });
});

test('the findings are typed as a paste with no Enter, naming the repository when it is not the folder of the session', async () => {
  const here = setup({ check: async () => branch(WEAK) });
  const answer = await here.invoke('draft-branch-findings', 's1', 'type');
  assert.equal(answer.text, 'In test/a.test.js you removed 1 assert: restore them or explain.');
  assert.deepEqual(here.typed, [['s1', `\u001b[200~${answer.text}\u001b[201~`]]);
  const attached = setup({ check: async () => branch(WEAK), repositoriesOf: () => ['/api'] });
  assert.match((await attached.invoke('draft-branch-findings', 's1', 'copy')).text, /^In the repository \/api:\nIn test/);
  assert.equal((await attached.invoke('draft-branch-findings', 's1', 'draft')).ok, true);
  assert.deepEqual(attached.typed, []);
});

test('a file name cannot end the paste or press Enter in the terminal', async () => {
  const weakened = [{ file: 'a\u001b[201~\rrm -rf x\u0007.test.js', kind: 'asserts', what: 'removed 1 assert' }];
  const { invoke, typed } = setup({ check: async () => branch({ weakened }) });
  await invoke('draft-branch-findings', 's1', 'type');
  const inside = typed[0][1].slice(6, -6);
  for (const key of ['\u001b', '\r', '\u0007']) assert.ok(!inside.includes(key));
});

test('nothing is typed with no weaker test, nor in a session that is busy', async () => {
  const clean = setup({ repositoriesOf: () => ['/api'] });
  assert.deepEqual(await clean.invoke('draft-branch-findings', 's1', 'type'), { error: 'No test got weaker.' });
  const busy = setup({ check: async () => branch(WEAK), draft: async () => 'not-ready' });
  assert.match((await busy.invoke('draft-branch-findings', 's1', 'type')).error, /idle/);
  assert.equal((await busy.invoke('draft-branch-findings', 's1', 'copy')).ok, true);
  assert.deepEqual([...clean.typed, ...busy.typed], []);
});

function proving(answer) {
  const root = repository({ 'package.json': JSON.stringify({ scripts: { test: 'node --test' } }), 'a.js': 'old' });
  write(root, { 'a.js': 'new', 'test/a.test.js': 't' });
  const { deps, ran } = proofDeps(answer ?? ((tree) => ({ code: textAt(tree, 'a.js') === 'new' ? 0 : 1 })));
  const all = setup({ folderOf: () => root, repositoriesOf: () => [root], check: async () => read(root), proof: deps });
  return { ...all, root, ran };
}

test('the proof runs only the command that was read, as it was read', async () => {
  const { invoke, ran } = proving();
  const plan = await invoke('prepare-red-proof', 's1');
  assert.deepEqual(plan.commands, ["npm test -- 'test/a.test.js'", 'npm test']);
  assert.deepEqual(await invoke('run-red-proof', 's1', 'rm -rf /'), { error: 'The tests of the branch changed since you read the command. Read it again.' });
  assert.deepEqual(await invoke('run-red-proof', 's1', ''), { error: 'This is not a valid request.' });
  assert.equal(ran.length, 0);
  assert.equal((await invoke('run-red-proof', 's1', plan.commands[0])).outcome, 'failed-before');
});

test('a shell that is not said is no reason to fail', async () => {
  const { invoke } = proving();
  assert.equal((await invoke('prepare-red-proof', 's1')).commands.length, 2);
});

test('one proof at a time, and a stop reaches the run that goes', async () => {
  let release;
  let killed = 0;
  let running;
  const started = new Promise((resolve) => (running = resolve));
  const { invoke, stop } = proving((_tree, { spec }) => {
    spec.onKill(() => {
      killed += 1;
      release({ cancelled: true });
    });
    return new Promise((resolve) => {
      release = resolve;
      running();
    });
  });
  const first = invoke('run-red-proof', 's1', 'npm test');
  assert.deepEqual(await invoke('run-red-proof', 's1', 'npm test'), { error: 'A check is running already.' });
  await started;
  // What the app does when it quits.
  stop();
  assert.equal((await first).reason, 'The run was stopped.');
  assert.equal(killed, 1);
});

test('a stop asked before the command started stops it as soon as it does, and not the next proof', async () => {
  let killed = 0;
  const { invoke } = proving((_tree, { spec }) => {
    let cancelled = false;
    spec.onKill(() => {
      killed += 1;
      cancelled = true;
    });
    return { cancelled };
  });
  const first = invoke('run-red-proof', 's1', 'npm test');
  assert.deepEqual(await invoke('cancel-red-proof'), { ok: true });
  assert.equal((await first).reason, 'The run was stopped.');
  assert.equal(killed, 1);
  assert.equal((await invoke('run-red-proof', 's1', 'npm test')).outcome, 'passed-before');
  assert.equal(killed, 1);
});
