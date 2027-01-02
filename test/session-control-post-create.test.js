// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// start_session in a new worktree of a project whose settings run the post-create command for agents: what the launcher gets
// (src/main/session-control.ts, session-control-worktree.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createSessionControl } = require(srcPaths.file('session-control'));
const { newWorktree } = require(srcPaths.file('session-control-worktree'));

// Where the command runs, whatever computer the test is on.
Object.defineProperty(process, 'platform', { value: 'linux' });

const APP = '/Users/demo/app';
const TREE = '/Users/demo/app.worktrees/feat';
const TOLD = "Task:\nDo the work\n\nIf AXIBOARD_POST_CREATE_EXIT is set, the project's post-create command ran in this folder before you started, and that is its exit status.";

/** A core with one Claude session in a project, whose createWorktree answers `made` next to the worktree. */
function makeControl(made) {
  const launches = [];
  const live = new Map([['lead', { sessionId: 'lead', type: 'cli', runtime: 'claude', projectPath: APP, projectId: 'p1', exited: false, busy: false, attention: false, starting: false }]]);
  const project = { id: 'p1', name: 'App', status: 'active' };
  const control = createSessionControl({
    launcher: {
      launch: async (spec, trusted) => {
        launches.push({ spec, trusted });
        return { sessionId: 'new' };
      },
    },
    db: { getMeta: () => null, getCachedSessionInfo: () => null, setSessionLaunch() {}, countLaunchedBy: () => 0, squadMembers: () => [] },
    projects: {
      listProjects: () => [project],
      listProjectFolders: () => [{ path: APP }],
      listTracks: () => [],
      resolveScheduleContext: () => ({ target: { projectPath: APP } }),
      isInside: () => false,
      listProjectSessions: () => [],
      hasSessions: () => false,
    },
    liveState: (id) => live.get(id) ?? null,
    liveStates: () => [...live.values()],
    readTail: async () => ({ messages: [] }),
    stopSession: async () => ({ ok: true }),
    settingsFor: () => ({ agentSessions: true, agentSessionsMaxChildren: 6, agentSessionsMaxDepth: 2, agentSessionsMaxRunning: 10 }),
    isCliEnabled: () => true,
    newId: () => 'squad-new',
    log: { error() {} },
    squads: {},
    wake() {},
    hasTools: () => true,
    createWorktree: async (_projectId, { branch }) => ({ ok: true, worktree: { path: TREE, branch, mainPath: APP }, ...made }),
  });
  const start = async (args) => {
    const result = await control.call('lead', 'start_session', { prompt: 'Do the work', worktree: 'feat', ...args });
    assert.equal(result.ok, true, result.error);
    return { value: result.value, ...launches.at(-1) };
  };
  return { start };
}

const ON = { postCreateCmd: 'npm ci', postCreateForAgents: true };

test('a Claude or Codex session in the worktree gets the command beside its launch, and its prompt says where to see how it ended', async () => {
  for (const cli of ['claude', 'codex']) {
    const { value, spec, trusted } = await makeControl(ON).start({ cli });
    assert.deepEqual(trusted.setup, { command: 'npm ci', mainPath: APP, worktreePath: TREE, branch: 'feat' }, cli);
    assert.equal(spec.initialPrompt, TOLD);
    assert.equal(spec.options.setup, undefined, 'never in the options, which are saved');
    assert.equal(value.worktreePath, TREE);
    assert.equal(value.postCreate, undefined);
  }
});

test('an OpenCode session does not run it, and the answer says so', async () => {
  const { value, spec, trusted } = await makeControl(ON).start({ cli: 'opencode' });
  assert.equal(value.postCreate, 'not run for OpenCode sessions');
  assert.equal(trusted.setup, undefined);
  assert.equal(spec.initialPrompt, 'Task:\nDo the work');
});

test('with the setting off, or no command, a session starts as before', async () => {
  for (const made of [{ postCreateCmd: 'npm ci', postCreateForAgents: false }, { postCreateCmd: 'npm ci' }, { postCreateCmd: '', postCreateForAgents: true }]) {
    for (const cli of ['claude', 'opencode']) {
      const { value, spec, trusted } = await makeControl(made).start({ cli });
      assert.equal(spec.initialPrompt, 'Task:\nDo the work', JSON.stringify(made));
      assert.equal('setup' in trusted, false);
      assert.equal('postCreate' in value, false);
    }
  }
});

test('a worktree whose hook failed is where the session starts, and the answer says it', async () => {
  const warnings = ['The worktree is there, but a hook of it failed: no'];
  const { value, spec } = await makeControl({ warnings }).start({ cli: 'codex' });
  assert.equal(spec.projectPath, TREE);
  assert.deepEqual(value.warnings, warnings);
  assert.equal('warnings' in (await makeControl({ warnings: [] }).start({ cli: 'codex' })).value, false);
});

test('a session that asks for no worktree runs no command, whatever the settings say', async () => {
  const { value, spec, trusted } = await makeControl(ON).start({ worktree: undefined });
  assert.equal('setup' in trusted, false);
  assert.equal(spec.initialPrompt, 'Task:\nDo the work');
  assert.equal(value.folder, APP);
});

test('on Windows it does not run, and the answer says so', async () => {
  const made = { worktree: { path: TREE, branch: 'feat', mainPath: APP }, ...ON };
  const asked = { folder: APP, branch: 'feat', cli: 'claude', platform: 'win32' };
  const answer = await newWorktree(async () => made, { id: 'p1' }, asked, assert.fail);
  assert.deepEqual(answer, { path: TREE, note: 'not run on Windows' });
});
