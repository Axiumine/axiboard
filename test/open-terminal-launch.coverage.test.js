// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What test/open-terminal-launch.test.js leaves out of src/main/app/open-terminal-launch.ts: the checks of a launched
// session, a start that fails, reattaching, and the command guard's rules.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createLaunchHelpers, createGuardRules } = require(srcPaths.file('src/main/app/open-terminal-launch.ts'));

test('a launched session cannot start while herdr-core is reconnecting', () => {
  const asked = [];
  const reconnecting = createLaunchHelpers(() => ({ hcEngine: { isConnected: () => false, reconnectIfLost: () => asked.push('reconnect') } }));
  assert.match(reconnecting.launchedSessionError({ launch: { by: 's1' } }), /reconnecting to herdr-core/);
  assert.deepEqual(asked, ['reconnect'], 'a connection that is lost, with no tries left, gets new ones');
  assert.equal(reconnecting.launchedSessionError({}), null, "the user's own session is not held");
  assert.equal(reconnecting.launchedSessionError(null), null);
  assert.equal(asked.length, 1);
  const connected = createLaunchHelpers(() => ({ hcEngine: { isConnected: () => true, reconnectIfLost: () => asked.push('never') } }));
  assert.equal(connected.launchedSessionError({ launch: {} }), null);
  assert.equal(asked.length, 1, 'a connection that is there is left alone');
  assert.equal(createLaunchHelpers(() => ({ hcEngine: null })).launchedSessionError({ launch: {} }), null, 'no engine to wait for');
});

test('a start that failed ends its process, and the session leaves the active ones only if it is still the one there', () => {
  const active = new Map();
  const helpers = createLaunchHelpers(() => ({ activeSessions: active }));
  const killed = [];
  const session = { pty: { kill: () => killed.push('a') } };
  active.set('s1', session);
  assert.deepEqual(helpers.endFailedStart('s1', session, 'boom'), { ok: false, error: 'boom' });
  assert.equal(session.stopRequested, true);
  assert.deepEqual(killed, ['a']);
  assert.equal(active.has('s1'), false);

  const other = {};
  active.set('s2', other);
  const stubborn = {
    pty: {
      kill() {
        throw new Error('already gone');
      },
    },
  };
  assert.deepEqual(helpers.endFailedStart('s2', stubborn, 'again'), { ok: false, error: 'again' });
  assert.equal(active.get('s2'), other, 'another session under that key stays');
});

test('reattaching hands the session to the window that asks, and says what it has', () => {
  const calls = [];
  const helpers = createLaunchHelpers(() => ({ sessionWindows: { reattach: (...args) => calls.push(args) } }));
  const agent = { mcpServer: { port: 1 }, ideLost: true };
  assert.deepEqual(helpers.reattachSession('k1', agent, 'window'), { ok: true, reattached: true, mcpActive: true, ideLost: true });
  assert.equal(agent.rendererAttached, true);
  assert.equal(agent.firstResize, true, 'an agent is resized by its first fit');
  const terminal = { isPlainTerminal: true };
  assert.deepEqual(helpers.reattachSession('k2', terminal, undefined), { ok: true, reattached: true, mcpActive: false, ideLost: false });
  assert.equal(terminal.firstResize, false);
  assert.deepEqual(calls, [
    ['k1', agent, 'window'],
    ['k2', terminal, undefined],
  ]);
});

test('a fork keeps what it has: a plain terminal, no source, a project of its own, or a source without one', () => {
  const metas = { src: { projectId: 'p1' }, bare: {} };
  const helpers = createLaunchHelpers(() => ({ getMeta: (id) => metas[id] || null }));
  const own = { forkFrom: 'src', projectId: 'mine' };
  assert.equal(helpers.withForkProject(own, false), own);
  assert.equal(helpers.withForkProject({ forkFrom: 'src' }, true).projectId, undefined, 'a terminal');
  assert.equal(helpers.withForkProject(null, false), null);
  const noFork = {};
  assert.equal(helpers.withForkProject(noFork, false), noFork);
  const unknown = { forkFrom: 'nobody' };
  assert.equal(helpers.withForkProject(unknown, false), unknown);
  const bare = { forkFrom: 'bare' };
  assert.equal(helpers.withForkProject(bare, false), bare);
  assert.deepEqual(helpers.withForkProject({ forkFrom: 'src' }, false), { forkFrom: 'src', projectId: 'p1', trackId: null });
});

function guards(over = {}) {
  const calls = { written: [], followed: [], errors: [], settings: [] };
  const rules = createGuardRules(() => ({
    getMeta: (sessionId) => (sessionId === 'of-an-app' ? { launchedBy: 'client:c1' } : null),
    path,
    sessionMcpDir: () => '/run/mcp',
    effectiveSettings: (projectPath) => ({ agentSessionsGuard: over.guard, agentSessionsForbid: `forbid for ${projectPath}` }),
    launchedClaudeSettings: (hooks) => {
      calls.settings.push(hooks);
      return { settings: hooks ?? 'plain' };
    },
    writeGuardRules: (file, forbid) => {
      calls.written.push([file, forbid]);
      if (over.writeThrows) throw new Error('disk full');
    },
    guardHooks: (file) => ({ hooksFor: file }),
    settingsArgument: (file, settings) => {
      if (over.settingsThrows) throw new Error('read only');
      return over.asFile ? `file beside ${file}` : settings;
    },
    followGuardRules: (file, forbid) => {
      calls.followed.push([file, forbid]);
      if (over.followThrows) throw new Error('cannot follow');
    },
    log: { error: (...args) => calls.errors.push(args.map(String).join(' ')) },
  }));
  return { rules, calls };
}

test("the command guard's rules live in the session folder, and only launched Claude sessions get settings", () => {
  const { rules, calls } = guards({ guard: true });
  assert.equal(rules.guardRulesFile(), path.join('/run/mcp', 'forbid.txt'));
  assert.equal(rules.launchedSessionSettings('claude', null, '/p'), null);
  assert.equal(rules.launchedSessionSettings('claude', {}, '/p'), null, 'not asked for by another session');
  assert.equal(rules.launchedSessionSettings('codex', { launch: {} }, '/p'), null, 'not a Claude session');
  assert.deepEqual(rules.launchedSessionSettings('claude', { launch: {} }, '/p'), { settings: { hooksFor: path.join('/run/mcp', 'forbid.txt') } });
  assert.deepEqual(calls.written, [[path.join('/run/mcp', 'forbid.txt'), 'forbid for /p']]);
});

test("with the guard off the session gets the app's hooks only, and a rules file that cannot be written is logged", () => {
  const off = guards({ guard: false });
  assert.deepEqual(off.rules.launchedSessionSettings('claude', { launch: {} }, null), { settings: 'plain' });
  assert.deepEqual(off.calls.written, []);

  const failing = guards({ guard: true, writeThrows: true });
  assert.deepEqual(failing.rules.launchedSessionSettings('claude', { launch: {} }, null), { settings: { hooksFor: path.join('/run/mcp', 'forbid.txt') } }, 'the session starts anyway');
  assert.match(failing.calls.errors[0], /could not write the command rules.*disk full/);
});

test('the settings are given as settingsArgument says, or as they are when their file cannot be written', () => {
  const asFile = guards({ guard: true, asFile: true });
  assert.equal(asFile.rules.launchedSessionSettings('claude', { launch: {} }, null), `file beside ${path.join('/run/mcp', 'forbid.txt')}`);

  const failing = guards({ guard: true, settingsThrows: true });
  assert.deepEqual(failing.rules.launchedSessionSettings('claude', { launch: {} }, null), { settings: { hooksFor: path.join('/run/mcp', 'forbid.txt') } });
  assert.match(failing.calls.errors[0], /could not write the settings file.*read only/);
});

test('a session an app outside Axiboard asked for has the guard even when it is off, also resumed', () => {
  const file = path.join('/run/mcp', 'forbid.txt');
  const { rules, calls } = guards({ guard: false });
  const guarded = { settings: { hooksFor: file } };
  assert.deepEqual(rules.launchedSessionSettings('claude', { launch: { launchedBy: 'client:c1' } }, '/p', 'new'), guarded);
  assert.deepEqual(rules.launchedSessionSettings('claude', null, '/p', 'of-an-app'), guarded, 'resumed: what was kept of it says so');
  assert.equal(rules.launchedSessionSettings('codex', null, '/p', 'of-an-app'), null);
  assert.equal(rules.guardAgain('/bin/zsh', null, 'of-an-app', guarded), ` '--settings' '${JSON.stringify(guarded)}'`, "and again after the folder's own arguments");
  assert.equal(rules.guardAgain('/bin/zsh', { launch: { launchedBy: 'client:c1' } }, 'new', '/run/guard.json'), " '--settings' '/run/guard.json'");
  assert.deepEqual([rules.guardAgain('zsh', { launch: { launchedBy: 'lead' } }, 'new', guarded), rules.guardAgain('zsh', null, 'of-an-app', null)], ['', '']);
  assert.deepEqual(calls.written, [
    [file, 'forbid for /p'],
    [file, 'forbid for /p'],
  ]);
});

test('a change of the rules is handed to the sessions the guard checks, and a failure is logged', () => {
  const ok = guards();
  ok.rules.guardRulesChanged();
  assert.deepEqual(ok.calls.followed, [[path.join('/run/mcp', 'forbid.txt'), 'forbid for null']]);
  const failing = guards({ followThrows: true });
  failing.rules.guardRulesChanged();
  assert.match(failing.calls.errors[0], /could not write the command rules.*cannot follow/);
});
