// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// start_session with the user's choice of Settings › CLIs & sessions › Who does the work
// (src/main/session-starts.ts with start-choice.ts), over testing/manage-app.js:
// which CLI, model and effort a session starts with when its caller does not say.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { APP, addSession, createManageApp, createWorld } = require('../testing/manage-app');

const sessionConfig = require(srcPaths.file('public/session-config'));

/** The settings of the folder: each CLI's model and effort, and options that are never a caller's. */
const FOLDER = {
  model: 'opus',
  effort: 'high',
  codexModel: 'gpt-demo',
  codexEffort: 'low',
  permissionMode: 'acceptEdits',
  allowedTools: 'Read',
  codexSandbox: 'workspace-write',
  codexApproval: 'on-request',
  addDirs: '/Users/demo/docs',
};
const CHOSEN = { workSessionsProvider: 'codex', workSessionsModel: 'gpt-mine', workSessionsEffort: 'high' };

/** An app with these settings over the folder's. `fails` gives the launcher's error for some options; `off` are the CLIs turned off. */
function make(settings = {}, { fails = () => null, off = [] } = {}) {
  const world = createWorld({ ...FOLDER, ...settings });
  const launches = [];
  const launch = async (spec, extra) => {
    launches.push({ spec, extra });
    const error = fails(spec.options);
    if (error) return { error, sessionId: '' };
    const sessionId = `new-${launches.length}`;
    addSession(world, sessionId, { ...extra.launch, live: { runtime: spec.runtime } });
    return { sessionId };
  };
  const createWorktree = async (_projectId, { repoPath, branch }) => ({ ok: true, worktree: { path: `${repoPath}.worktrees/${branch}`, branch, mainPath: repoPath }, attached: true });
  const app = createManageApp(world, { launcher: { launch }, isCliEnabled: (cli) => !off.includes(cli), createWorktree, carryClaudeAnswers: async () => ({ ok: true, keys: [] }) });
  const start = (args) => app.use('start_session', { prompt: 'Do the work', ...args });
  const no = (args) => app.refused('start_session', { prompt: 'Do the work', ...args });
  /** The CLI, the model and the effort of the last launch. */
  const last = () => {
    const { runtime, options } = launches.at(-1).spec;
    return [runtime, options.model ?? options.codexModel ?? options.opencodeModel, options.effort ?? options.codexEffort ?? options.opencodeEffort];
  };
  return { ...app, launches, start, no, last };
}

test('with no choice of the user, a start is the one of before, option by option', async () => {
  const blank = { workReasoningProvider: 'codex', workReasoningModel: 'gpt-r', workReasoningEffort: 'low', workSessionsProvider: '', workSessionsModel: '', workSessionsEffort: '' };
  for (const args of [{}, { cli: 'codex' }, { cli: 'opencode' }, { model: 'sonnet' }, { effort: 'max' }, { cli: 'codex', model: 'gpt-x', effort: 'ultra' }, { worktree: 'feat/x' }]) {
    const [before, now] = [make(), make(blank)];
    assert.deepEqual(await now.start(args), await before.start(args));
    assert.deepEqual(now.launches, before.launches, JSON.stringify(args));
    assert.equal(now.launches[0].spec.runtime, args.cli ?? 'claude', "the caller's own CLI");
  }
});

test("the user's choice starts the session when the caller names nothing, with the rest from the folder", async () => {
  const app = make(CHOSEN);
  const value = await app.start();
  assert.deepEqual([value.cli, value.name, value.folder], ['codex', 'codex-1', APP]);
  assert.deepEqual(app.launches[0].spec.options, { ...sessionConfig.resolveOptions('codex', app.world.settings, {}), codexModel: 'gpt-mine', codexEffort: 'high' });
});

test("what the caller names wins over the user's choice, and the two are never mixed", async () => {
  const app = make(CHOSEN);
  await app.start({ cli: 'claude' });
  assert.deepEqual(app.last(), ['claude', 'opus', 'high'], "the folder's model and effort");
  await app.start({ model: 'sonnet' });
  assert.deepEqual(app.last(), ['claude', 'sonnet', 'high'], "a model alone is one of the caller's CLI");
  await app.start({ cli: 'codex', model: 'gpt-x' });
  assert.deepEqual(app.last(), ['codex', 'gpt-x', 'low'], 'without the effort chosen for another model');
  await app.start({ effort: 'ultra' });
  assert.deepEqual(app.last(), ['codex', 'gpt-mine', 'ultra']);
});

test('a choice whose CLI is turned off is not used; one the caller names is still refused', async () => {
  const app = make(CHOSEN, { off: ['codex'] });
  await app.start();
  assert.deepEqual(app.last(), ['claude', 'opus', 'high']);
  assert.equal(await app.no({ cli: 'codex' }), "Codex is turned off in Axiboard's settings.");
  assert.equal(app.launches.length, 1);
});

test('the choice reaches a new worktree too', async () => {
  const app = make(CHOSEN);
  assert.match((await app.start({ worktree: 'feat/x' })).worktreePath, /feat\/x$/);
  assert.deepEqual(app.last(), ['codex', 'gpt-mine', 'high']);
});

test('a session that goes on, or is copied, keeps its CLI and its model whatever the user chose', async () => {
  for (const args of [{ resume: 'was' }, { forkFrom: 'was' }]) {
    const [before, now] = [make(), make(CHOSEN)];
    for (const app of [before, now]) {
      addSession(app.world, 'was', { squadId: 'squad', squadName: 'was', launchedBy: 'lead', live: null });
      assert.equal((await app.start(args)).cli, 'claude');
    }
    const { options } = now.launches[0].spec;
    assert.deepEqual([options.model, options.effort], ['opus', 'high']);
    assert.deepEqual(now.launches, before.launches, JSON.stringify(args));
  }
});

test('a model of the choice that OpenCode does not have does not stop the start, and the caller is told', async () => {
  const chosen = { workSessionsProvider: 'opencode', workSessionsModel: 'gone/model', workSessionsEffort: 'high' };
  const app = make(chosen, { fails: ({ opencodeModel }) => (opencodeModel === 'gone/model' ? 'OpenCode has no model gone/model.' : null) });
  const value = await app.start();
  assert.deepEqual(
    app.launches.map(({ spec }) => [spec.runtime, spec.options.opencodeModel, spec.options.opencodeEffort]),
    [
      ['opencode', 'gone/model', 'high'],
      ['opencode', '', ''],
    ],
  );
  assert.deepEqual([value.cli, value.note], ['opencode', "Started without the model and the effort chosen in Axiboard's settings: OpenCode has no model gone/model."]);
});

test('when OpenCode cannot start at all, its reason is given, and a model the caller names is not given up', async () => {
  const app = make({ workSessionsProvider: 'opencode', workSessionsModel: 'a/b' }, { fails: () => 'OpenCode is not installed.' });
  assert.deepEqual([await app.no(), app.launches.length], ['OpenCode is not installed.', 2]);
  assert.deepEqual([await app.no({ cli: 'opencode', model: 'c/d' }), app.launches.length], ['OpenCode is not installed.', 3]);
});
