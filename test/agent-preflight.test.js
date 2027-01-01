// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is checked before a session of an agent starts (agents/preflight.ts): the agent, its effort, the folder, the CLI
// and whether the shell has it, and what a launch with nobody to ask is told.
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { profileOf, requestOf, folderOf, setUp, codesOf, PROJECT } = require('./helpers/agent-preflight-rig');

const { quotaReserve } = require(paths.file('src/main/agents/quota-reserve'));

afterEach(() => quotaReserve.connect(null));

test('with everything in order the start may happen, and says on which account and how it is paid', async () => {
  const { check, asked } = setUp();
  assert.deepEqual(await check.check(requestOf()), { ok: true, cli: 'claude', account: 'label:shell-account', billing: 'subscription', problems: [], notes: [] });
  assert.equal(await check.refusal(requestOf()), null);
  assert.deepEqual(asked.billing[0], { cli: 'claude', account: 'shell-account', root: PROJECT, envFiles: [] });
});

test('a session of no folder is looked at from home', async () => {
  const { check, asked } = setUp();
  await check.check(requestOf({ projectId: null, projectPath: '' }));
  assert.equal(asked.billing[0].account, 'home-account');
  assert.equal(asked.billing[0].root, '/users/demo');
});

test('an agent that is gone is said, and nothing else is looked at', async () => {
  const { check, asked } = setUp({ profile: null });
  const answer = await check.check(requestOf({ cli: 'codex' }));
  assert.deepEqual([answer.ok, answer.cli, codesOf(answer)], [false, 'codex', ['stop:agent-missing']]);
  assert.equal((await check.check(requestOf())).cli, 'claude');
  assert.deepEqual(asked.folder, []);
});

test('an archived agent and one not approved do not start', async () => {
  const { check } = setUp({ profile: profileOf({ status: 'archived', approved: false }) });
  const answer = await check.check(requestOf());
  assert.deepEqual(codesOf(answer), ['stop:agent-archived', 'stop:agent-not-approved']);
  assert.match(await check.refusal(requestOf()), /Reviewer is archived.*Reviewer is not approved/);
});

test('over its limit of the week, a start a session asks for stops and one the user asks for is told', async () => {
  quotaReserve.connect({ agentOver: (id) => `${id} is over its week.`, settings: () => ({}) });
  const { check } = setUp();
  const mine = await check.check(requestOf());
  assert.deepEqual([mine.ok, codesOf(mine)], [true, ['warn:weekly-limit']]);
  assert.deepEqual(codesOf(await check.check(requestOf({ bySession: true }))), ['stop:weekly-limit']);
});

test('a folder that is gone and a CLI that is off stop before anything of the folder is read', async () => {
  const gone = setUp({ folderExists: () => false, profile: profileOf({ approved: false }) });
  const answer = await gone.check.check(requestOf());
  assert.deepEqual(codesOf(answer), ['stop:agent-not-approved', 'stop:folder-missing']);
  assert.ok(answer.problems[1].text.includes(PROJECT));
  const off = setUp({ isCliEnabled: (cli) => cli !== 'codex' });
  assert.deepEqual(codesOf(await off.check.check(requestOf({ cli: 'codex' }))), ['stop:cli-off']);
  assert.deepEqual([gone.asked.folder, off.asked.folder], [[], []]);
});

test('an effort the CLI does not have stops; one Codex does not list for the model is a warning', async () => {
  const bad = setUp({ profile: profileOf({ effort: 'heroic' }) });
  assert.deepEqual(codesOf(await bad.check.check(requestOf())), ['stop:effort-invalid']);
  assert.deepEqual(codesOf(await bad.check.check(requestOf({ cli: 'codex' }))), [], "the agent's effort is for its own CLI");

  const codex = (more, listed) => setUp({ profile: profileOf({ cli: 'codex', model: 'gpt-x', effort: 'high', ...more }), codexEfforts: () => listed }).check.check(requestOf());
  assert.deepEqual(codesOf(await codex({}, ['low', 'medium'])), ['warn:effort-not-listed']);
  for (const listed of [['high'], [], null]) assert.deepEqual(codesOf(await codex({}, listed)), []);
  assert.deepEqual(codesOf(await codex({ model: '' }, ['low'])), [], 'no model to list for');
});

test('a CLI the shell does not find stops, unless the folder runs something that may bring it', async () => {
  const of = async (presence, folder) => codesOf(await setUp({ presence: async () => presence, folder: folderOf(folder) }).check.check(requestOf()));
  assert.deepEqual(await of('missing'), ['stop:cli-missing']);
  assert.deepEqual(await of('missing', { hasPreLaunch: true }), ['warn:cli-not-seen']);
  assert.deepEqual(await of('missing', { envFiles: ['/work/local.sh'] }), ['warn:cli-not-seen']);
  assert.deepEqual(await of('broken'), ['warn:cli-broken']);
  assert.deepEqual(await of('unknown'), []);
});

test('a CLI the shell does not find is said of any session, and nothing where that cannot be told', async () => {
  const of = (presence, folder, cli = 'codex') => setUp({ presence: async () => presence, folder: folderOf(folder) }).check.missingCli(cli, 'p1', PROJECT);
  assert.match(await of('missing'), /^Codex is not installed, or your shell does not find it\./);
  for (const [presence, folder] of [['found'], ['unknown'], ['broken'], ['missing', { hasPreLaunch: true }], ['missing', { envFiles: ['/work/local.sh'] }]]) {
    assert.equal(await of(presence, folder), null, presence);
  }
  assert.equal(await of('missing', {}, 'not-a-cli'), null);
});

test('a shell that cannot carry the instructions is said, and that OpenCode cannot be read-only there', async () => {
  const { check } = setUp({ folder: folderOf({ shell: '/usr/bin/fish' }) });
  const textOf = async (more) => (await check.check(requestOf(more))).problems.find((one) => one.code === 'instructions-fallback')?.text;
  assert.match(await textOf({ cli: 'codex' }), /^With this shell, Codex gets .*first message\. A POSIX shell/);
  assert.match(await textOf({ cli: 'opencode', readOnly: true }), /OpenCode .*cannot be started read-only either/);
  assert.doesNotMatch(await textOf({ cli: 'opencode' }), /read-only/);
  assert.equal(await textOf({ cli: 'claude' }), undefined);
});

test('the notes say whose model and account are used, and what cannot be seen', async () => {
  const other = setUp({ profile: profileOf({ model: 'opus', claudeConfigDir: '/acc/agent' }) });
  assert.match((await other.check.check(requestOf({ cli: 'codex' }))).notes.join(), /model and effort are for Claude Code: this session uses the ones of Codex/);
  const effort = setUp({ profile: profileOf({ effort: 'high' }) });
  const opencode = await effort.check.check(requestOf({ cli: 'opencode' }));
  assert.equal(opencode.notes.length, 2);
  assert.match(opencode.notes[1], /OpenCode is signed in cannot be seen/);
  assert.deepEqual((await setUp().check.check(requestOf({ cli: 'codex' }))).notes, [], 'an agent with no model has nothing to say');
  const project = setUp({ profile: profileOf({ claudeConfigDir: '/acc/agent' }), folder: folderOf({ projectAccount: '/acc/project' }) });
  assert.deepEqual((await project.check.check(requestOf())).notes, ["The project's Claude account is used, not the agent's."]);
  const same = setUp({ profile: profileOf({ claudeConfigDir: '/acc/project' }), folder: folderOf({ projectAccount: '/acc/project' }) });
  assert.deepEqual((await same.check.check(requestOf())).notes, []);
});
