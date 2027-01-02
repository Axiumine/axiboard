// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an agent that comes from a file may do in a folder (src/main/agents/launch-policy.ts), for every value the file
// can have and every value the folder can have, when the user starts it: that is when the agent's permissions hold.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { setup } = require('./helpers/agent-package-world');
const { TEAM, agentFile, computer, files, looked, previewed, put, taken, text, written } = require('./helpers/repository-agents-world');

const { agentPolicy, starterOf } = require(paths.file('src/main/agents/launch-policy.ts'));
const { strictest } = require(paths.file('shared/src/agent-profile.ts'));
const { CODEX_APPROVAL_POLICIES, CODEX_SANDBOX_MODES, PERMISSION_MODES } = require(paths.file('shared/src/session-config.ts'));

const valuesOf = (choices) => choices.map(({ value }) => value);
const PERMISSIONS = [
  ['permissionMode', 'claude', valuesOf(PERMISSION_MODES)],
  ['codexSandbox', 'codex', valuesOf(CODEX_SANDBOX_MODES)],
  ['codexApproval', 'codex', valuesOf(CODEX_APPROVAL_POLICIES)],
  ['dangerouslySkipPermissions', 'claude', [false, true]],
];

/** What the session gets in a folder that says `folder`, when the user starts the agent. */
function granted(permissions, { key, cli, folder }) {
  const profile = { cli, model: '', effort: '', permissions };
  return agentPolicy({ options: { [key]: folder }, cli, profile, saved: null, starter: starterOf({}, null) }).options[key];
}

const isWider = (key, value, folder) => value !== folder && strictest({ [key]: folder }, { [key]: value })[key] === folder;

/** `key: value over folder` for each value of a file that gives a session more than its folder does. */
function widened(taken) {
  return PERMISSIONS.flatMap(([key, cli, values]) => values.flatMap((value) => values.filter((folder) => isWider(key, granted(taken(key, value), { key, cli, folder }), folder)).map((folder) => `${key}: ${value} over ${folder}`)));
}

/** What the JSON file of Settings lets through today: a user who starts the agent in a stricter folder gets more than it says. */
const WIDER_TODAY = [...['null over default', 'null over plan', 'null over dontAsk', 'default over plan', 'default over dontAsk', 'dontAsk over plan'].map((one) => `permissionMode: ${one}`), ...['codexSandbox:  over read-only', 'codexApproval:  over on-request']];

test('the JSON file of Settings takes values that are wider than those of a stricter folder', async (t) => {
  const world = setup(t);
  const kept = new Map();
  for (const [key, , values] of PERMISSIONS) {
    for (const [index, value] of values.entries()) {
      const id = `${key.toLowerCase()}-${index}`;
      const { token } = await world.ask('read-agents-file', JSON.stringify({ version: 1, agents: [{ id, name: id, permissions: { [key]: value } }] }));
      await world.ask('import-agents-file', token);
      kept.set(`${key} ${value}`, world.agents.store.list().find(({ slug }) => slug === id).permissions);
    }
  }
  assert.deepEqual(widened((key, value) => kept.get(`${key} ${value}`)).toSorted(), WIDER_TODAY.toSorted());
});

test('a file of a repository gives an agent no permission that is wider than those of any folder', async (t) => {
  const world = computer(t);
  const kept = new Map();
  const strictestOf = new Map();
  for (const [key, , values] of PERMISSIONS) {
    strictestOf.set(
      key,
      values.reduce((one, value) => strictest({ [key]: one }, { [key]: value })[key], values[0]),
    );
    for (const [index, value] of values.entries()) {
      const id = `${key.toLowerCase()}-${index}`;
      put(world, `agents/${id}/agent.json`, agentFile({ name: id, permissions: { [key]: value } }));
      put(world, `agents/${id}/INSTRUCTIONS.md`, 'Read.\n');
      const { look, id: made } = await taken(world, 'agent', id);
      const { permissions } = world.agents.store.get(made);
      kept.set(`${key} ${value}`, permissions);
      const isStrictest = value === strictestOf.get(key);
      assert.deepEqual(permissions, isStrictest ? { [key]: value } : {}, `${key}: ${value}`);
      assert.equal(
        look.items[0].notes.some((note) => note === `Permissions that only you can give, on the page of the agent, and are not taken from a repository: ${key}.`),
        !isStrictest,
        `${key}: ${value}`,
      );
    }
  }
  assert.deepEqual(
    widened((key, value) => kept.get(`${key} ${value}`)),
    [],
  );
});

test('only the strictest permissions are written, and the others are told', async (t) => {
  const world = computer(t);
  for (const [key, , values] of PERMISSIONS) {
    const strict = values.reduce((one, value) => strictest({ [key]: one }, { [key]: value })[key], values[0]);
    for (const [index, value] of values.entries()) {
      const { id, slug } = world.agents.create({ name: `${key} ${index}`, instructions: 'Read.', permissions: { [key]: value } });
      await written(world, 'agent', id);
      assert.deepEqual(JSON.parse(text(world, `agents/${slug}/agent.json`)).permissions, value === strict ? { [key]: value } : undefined, `${key}: ${value}`);
    }
  }
});

test('what an agent that is here may do is not the file’s to say, whoever it follows', async (t) => {
  const world = computer(t);
  const { agents } = world;
  const { id, slug } = agents.create({ name: 'Reader', instructions: 'Read.', permissions: { permissionMode: 'plan' }, toolGroups: ['read'], callable: false, proposes: false });
  await written(world, 'agent', id);
  put(world, `agents/${slug}/agent.json`, agentFile({ role: 'Reads', permissions: { permissionMode: 'bypassPermissions', dangerouslySkipPermissions: true }, toolGroups: ['read', 'plan'] }));
  const { look } = await taken(world, 'agent', slug);
  const { role, permissions, toolGroups, callable, proposes } = agents.store.get(id);
  assert.deepEqual([role, permissions, toolGroups, callable, proposes], ['Reads', { permissionMode: 'plan' }, ['read'], false, false]);
  assert.ok(look.items[0].notes.includes('What it may do stays as you set it here.'), JSON.stringify(look.items[0].notes));
});

test('the limits of a new agent are those of its file, and a limit that is not known stops the import', async (t) => {
  const world = computer(t);
  const extra = Object.fromEntries(Array.from({ length: 25 }, (_one, index) => [`extra${index}`, index]));
  put(world, 'agents/reader/agent.json', agentFile({ toolGroups: ['read'], callable: false, proposes: false, ...extra }));
  put(world, 'agents/reader/INSTRUCTIONS.md', 'Read.\n');
  const { look, id } = await taken(world, 'agent', 'reader');
  const { toolGroups, callable, proposes } = world.agents.store.get(id);
  assert.deepEqual([toolGroups, callable, proposes], [['read'], false, false]);
  assert.match(look.items[0].notes[0], /^Not taken from agent\.json: extra0, .*extra19 and 5 more\.$/);
  put(world, 'agents/other/agent.json', agentFile({ toolGroups: ['everything'] }));
  put(world, 'agents/other/INSTRUCTIONS.md', 'Read.\n');
  assert.match((await looked(world, 'agent', 'other')).error, /^Reader: .*Invalid tool groups/);
});

test('the account, the approval and every other key of a file are told and left', async (t) => {
  const world = computer(t);
  const extra = { approved: true, claudeConfigDir: '/home/jo/.claude', catalogId: 'debugger', slug: 'other', status: 'archived', archived: true, basedOn: 'debugger', id: 'other' };
  put(world, 'agents/reader/agent.json', agentFile({ ...extra, permissions: 'all', toolGroups: 'all', callable: 'no', proposes: 0, skills: 'plain-words' }));
  put(world, 'agents/reader/INSTRUCTIONS.md', 'Read.\n');
  put(world, 'agents/reader/memory.md', 'Remember this.');
  put(world, 'agents/reader/notes.txt', 'By hand.');
  put(world, 'agents/reader/actions.json', '[]');
  const { look, id } = await taken(world, 'agent', 'reader');
  const { approved, claudeConfigDir, catalogId, slug, status, permissions, toolGroups, callable, proposes } = world.agents.store.get(id);
  assert.deepEqual([approved, claudeConfigDir, catalogId, slug, status], [false, '', null, 'reader', 'active']);
  assert.deepEqual([permissions, toolGroups, callable, proposes], [{}, null, true, true]);
  const { memories, actions, skillBook } = world.agents.knowledge;
  assert.deepEqual([memories.list(id).length, actions.list(id).length, skillBook.stored(id).length], [0, 0, 0]);
  const { notes } = look.items[0];
  const told = (what, name) =>
    notes.some(
      (note) =>
        note.startsWith(`${what}: `) &&
        note
          .slice(what.length + 2, -1)
          .split(', ')
          .includes(name),
    );
  for (const key of Object.keys(extra)) assert.ok(told('Not taken from agent.json', key), `${key}: ${notes}`);
  for (const file of ['memory.md', 'notes.txt', 'actions.json']) assert.ok(told('Files that are not read', file), `${file}: ${notes}`);
  const { files: changed, removed } = await previewed(world, 'agent', id);
  assert.deepEqual([changed.map((file) => file.path), removed], [[`${TEAM}/agents/reader/agent.json`], []], 'what somebody else keeps beside them is not taken away');
  assert.equal(files(world).length, 5);
  assert.ok((await looked(world, 'agent', 'reader')).token);
});
