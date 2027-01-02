// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/open-terminal.ts starting a CLI the user added (other-clis.ts), over the fixture of stand-ins: a window
// names it by its id, the command is the one saved, and nothing but a window of the computer may start one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const { fixture } = require('../testing/open-terminal-fixture');
const srcPaths = require('../testing/paths');
const { LOCAL_INTERFACE } = require(srcPaths.file('src/main/other-cli-start.ts'));

const MINE = { id: 'mine', name: 'Mine', command: 'mine --fast "two words"' };
const WINDOW = { event: { sender: { id: 1 } } };
const GONE = 'This CLI is no longer in Settings › CLIs. Add it again, or open a Terminal.';

const withMine = (over = {}) => fixture({ ...over, deps: { otherCli: (id) => (id === 'mine' ? MINE : undefined), cleanPtyEnv: { PATH: '/usr/bin:/bin' }, ...over.deps } });

test("a window starts it by its id, in the project's folder, with the command that is saved", async () => {
  const f = withMine({ projects: { envFilesFor: async () => ['/project/local.sh'] } });
  const result = await f.launch('t1', true, { type: 'terminal', projectId: 'p', trackId: 'k', otherCliId: 'mine' }, WINDOW);
  assert.equal(result.ok, true);
  const { args, options, labels } = f.calls.spawn;
  const line = args.at(-1);
  assert.match(line, /mine --fast "two words"$/, 'the command, last');
  assert.ok(line.indexOf('/project/local.sh') >= 0 && line.indexOf('/project/local.sh') < line.indexOf('mine --fast'), 'after the environment files');
  assert.ok(args.includes('-c'), 'the shell runs it, and ends with it');
  assert.equal(options.cwd, os.tmpdir());
  assert.equal(options.env.AXIBOARD_MCP_TOKEN, undefined, 'it is given no tools of Axiboard');
  assert.deepEqual([labels.kind, labels.otherCli, labels.otherCliName, labels.projectId, labels.trackId], ['terminal', 'mine', 'Mine', 'p', 'k']);
  assert.equal(JSON.stringify(labels).includes('--fast'), false, 'its command is not kept with the terminal');
});

test("the project's Claude account goes before the command, as in a terminal", async () => {
  const f = withMine({ projects: { claudeAccountOf: () => 'acc' } });
  assert.equal((await f.launch('t1', true, { type: 'terminal', projectId: 'p', otherCliId: 'mine' }, WINDOW)).ok, true);
  assert.match(f.calls.spawn.args.at(-1), /CLAUDE_CONFIG_DIR=.*\/acc\/dir.*; mine --fast/);
});

test('its session is a terminal that says which CLI it runs, and has no busy or idle state', async () => {
  const made = [];
  const activity = { createTerminalActivity: (given) => made.push(given) && { given } };
  const f = withMine({ deps: activity });
  await f.launch('t1', true, { type: 'terminal', otherCliId: 'mine' }, WINDOW);
  const session = f.sessions.get('t1');
  assert.equal(session.isPlainTerminal, true);
  assert.deepEqual(session.otherCli, { id: 'mine', name: 'Mine' }, 'and not its command');
  assert.equal(session.activity, null);
  assert.deepEqual(made, []);
  await f.launch('t2', true, { type: 'terminal' }, WINDOW);
  assert.equal(made.length, 1, "a shell's is read, as before");
  assert.equal('otherCli' in f.sessions.get('t2'), false);
  assert.equal('otherCli' in f.calls.spawn.labels, false);
});

test('a command a window sends is not read', async () => {
  const f = withMine();
  await f.launch('t1', true, { type: 'terminal', otherCliId: 'mine', command: 'evil', otherCli: { id: 'mine', name: 'Mine', command: 'evil' } }, WINDOW);
  assert.match(f.calls.spawn.args.at(-1), /mine --fast/);
  assert.equal(JSON.stringify(f.calls.spawn).includes('evil'), false);
  await f.launch('t2', true, { type: 'terminal', otherCli: { id: 'mine', name: 'Mine', command: 'evil' } }, WINDOW);
  assert.equal(JSON.stringify(f.calls.spawn).includes('evil'), false, 'without an id it is a shell');
});

test('an id that is not in the settings starts nothing, and says so', async () => {
  const f = withMine();
  for (const otherCliId of ['gone', '', 7, { id: 'mine' }]) {
    assert.deepEqual(await f.launch('t1', true, { type: 'terminal', otherCliId }, WINDOW), { ok: false, error: GONE });
  }
  assert.equal(f.calls.spawn, null);
  assert.equal(f.sessions.size, 0);
});

test('a phone, a schedule and another session, which call without a window, start none', async () => {
  const f = withMine();
  for (const event of [null, {}]) {
    const result = await f.launch('t1', true, { type: 'terminal', otherCliId: 'mine' }, { event });
    assert.equal(result.ok, false);
    assert.match(result.error, /Only a window of Axiboard on this computer/);
  }
  assert.equal(f.calls.spawn, null);
});

test("Axiboard Server's terminal, which is this computer's own interface and no window, starts it too", async () => {
  const f = withMine();
  assert.equal((await f.launch('t1', true, { type: 'terminal', otherCliId: 'mine' }, { event: LOCAL_INTERFACE })).ok, true);
  assert.match(f.calls.spawn.args.at(-1), /mine --fast/);
});

test('a session of a known CLI does not become one', async () => {
  const f = withMine();
  assert.equal((await f.launch('s1', true, { otherCliId: 'mine' }, WINDOW)).ok, true);
  assert.equal('otherCli' in f.sessions.get('s1'), false);
  assert.equal(JSON.stringify(f.calls.spawn.args).includes('mine --fast'), false);
});
