// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Export and import as a window asks them (agent-package-ipc.ts, agent-package-service.ts), put together as the app
// does (app/agent-package-wiring.ts), on the real stores of the agents.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { createAgents } = require(paths.file('src/main/app/agents-wiring.ts'));
const { registerAgentPackages } = require(paths.file('src/main/app/agent-package-wiring.ts'));
const { createRemoteApi } = require(paths.file('src/main/remote-api.ts'));
require(paths.file('src/main/remote-agents-package.ts'));
const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));

const plain = (value) => JSON.parse(JSON.stringify(value));

function temp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-export-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

/** The app with one project, a window whose dialog answers `chosen`, and a home of its own. */
function setup(t, { catalog } = {}) {
  const root = temp(t);
  const [home, project, attached, out] = ['home', 'fernwood-shop', 'lantern-infra', 'out'].map((name) => path.join(root, name));
  for (const dir of [home, project, attached, out]) fs.mkdirSync(dir);
  const before = process.env.HOME;
  process.env.HOME = home;
  t.after(() => {
    process.env.HOME = before;
  });
  const database = memoryDatabase();
  createScheduleTables(database);
  const db = {
    database,
    getSetting: () => ({}),
    getMeta: () => null,
    getCachedSessionInfo: () => null,
    getProject: (id) => (id === 'p1' ? { id, root: project } : null),
    getTrack: () => null,
    listProjects: () => [{ id: 'p1' }],
    listProjectFolders: () => [{ path: attached }, { path: project }],
  };
  const handlers = new Map();
  const ipcMain = { handle: (channel, fn) => handlers.set(channel, fn) };
  const events = [];
  const isCliEnabled = () => true;
  const quiet = () => {};
  const app = { userDataDir: path.join(root, 'data'), log: { info: quiet, warn: quiet, error: quiet }, notifications: { send: quiet }, addSink: quiet };
  const agents = createAgents({ ipcMain, db, ...app, activeSessions: new Map(), emit: (...args) => events.push(args), isCliEnabled, isClaudeAccount: () => true, schedulesChanged: quiet });
  const world = { root, home, project, attached, out, agents, events, chosen: out, canceled: false, window: {}, dialogs: [] };
  registerAgentPackages({
    ipcMain,
    agents,
    db,
    dialog: {
      showOpenDialog: async (win, options) => {
        world.dialogs.push([win, options]);
        return { canceled: world.canceled, filePaths: world.chosen ? [world.chosen] : [] };
      },
    },
    windowOf: (sender) => (sender === 'gone' ? null : world.window),
    isCliEnabled,
    codexHarness: () => catalog,
  });
  world.ask = async (channel, ...args) => plain(await handlers.get(channel)({ sender: 'page' }, ...args));
  world.askFrom = async (event, channel, ...args) => plain(await handlers.get(channel)(event, ...args));
  return world;
}

/** An agent with a bit of everything, some of it that must not leave. */
function full({ agents, home, project, attached }) {
  const made = agents.create({ name: 'Reviewer', role: 'Reviews', instructions: `Look in ${project} and ${attached} and ${home}/notes.`, permissions: { dangerouslySkipPermissions: true } });
  const { actions, skillBook, memories } = agents.knowledge;
  actions.save(made.id, { name: 'Check', prompt: 'check it', opens: 'session' });
  skillBook.save(made.id, { name: 'ship', description: 'Ships', body: 'Ship it.' });
  memories.add(made.id, { kind: 'lesson', text: 'Small steps' });
  return made;
}

test('an export is written as it was shown, in a folder of its own, and never over another', async (t) => {
  const world = setup(t);
  const agent = full(world);
  const preview = await world.ask('preview-agent-export', agent.id, true);
  const all = JSON.stringify(preview.files);
  for (const secret of [world.home, world.project, world.attached, 'dangerously']) assert.ok(!all.includes(secret), secret);
  const saved = await world.ask('save-agent-export', agent.id, true, preview.hash);
  assert.deepEqual(saved, { ok: true, folder: path.join(world.out, 'reviewer-agent') });
  for (const file of preview.files) assert.equal(fs.readFileSync(path.join(saved.folder, file.path), 'utf8'), file.text);
  assert.equal((await world.ask('save-agent-export', agent.id, true, preview.hash)).folder, path.join(world.out, 'reviewer-agent-2'));
  assert.equal(world.dialogs[0][1].title, 'Export the agent');
  assert.equal(world.dialogs[0][0], world.window);
});

test('an agent that changed since its preview is not saved, and no dialog opens', async (t) => {
  const world = setup(t);
  const agent = full(world);
  const { hash } = await world.ask('preview-agent-export', agent.id, false);
  world.agents.update(agent.id, { instructions: 'Something else.' });
  assert.match((await world.ask('save-agent-export', agent.id, false, hash)).error, /changed since this preview/);
  assert.equal(world.dialogs.length, 0);
  assert.deepEqual(fs.readdirSync(world.out), []);
});

test('a dialog that is closed, or has no window to open over, writes and reads nothing', async (t) => {
  const world = setup(t);
  const agent = full(world);
  const { hash } = await world.ask('preview-agent-export', agent.id, false);
  world.canceled = true;
  assert.deepEqual(await world.ask('save-agent-export', agent.id, false, hash), { canceled: true });
  assert.deepEqual(await world.ask('pick-agent-import', 'folder'), { canceled: true });
  world.canceled = false;
  world.chosen = null;
  assert.deepEqual(await world.ask('pick-agent-import', 'file'), { canceled: true });
  world.chosen = world.out;
  assert.deepEqual(await world.askFrom({ sender: 'gone' }, 'save-agent-export', agent.id, false, hash), { canceled: true });
  assert.deepEqual(await world.askFrom({}, 'pick-agent-import', 'folder'), { canceled: true });
  assert.deepEqual(fs.readdirSync(world.out), []);
});

test('a folder that cannot be written is told as an error', async (t) => {
  const world = setup(t);
  const agent = full(world);
  const { hash } = await world.ask('preview-agent-export', agent.id, false);
  world.chosen = path.join(world.out, 'gone');
  assert.match((await world.ask('save-agent-export', agent.id, false, hash)).error, /ENOENT/);
});

test('what a page sends is checked before anything is read', async (t) => {
  const { ask } = setup(t);
  for (const bad of [
    [undefined, true],
    ['', true],
    ['x'.repeat(4097), true],
    [5, true],
  ])
    assert.match((await ask('preview-agent-export', ...bad)).error, /not a text/);
  assert.match((await ask('preview-agent-export', 'a', 'yes')).error, /not a yes or a no/);
  assert.match((await ask('preview-agent-export', 'none', false)).error, /no such agent/);
  assert.match((await ask('pick-agent-import', 'destination')).error, /a folder or a file/);
  assert.match((await ask('read-importable-subagent', {})).error, /not a text/);
  assert.match((await ask('import-agent', 'unknown')).error, /not kept any more/);
});

test('an exported agent comes back not approved, with no permissions, its skill off and its memory waiting', async (t) => {
  const world = setup(t);
  const first = full(world);
  const { hash } = await world.ask('preview-agent-export', first.id, true);
  world.chosen = (await world.ask('save-agent-export', first.id, true, hash)).folder;
  const preview = await world.ask('pick-agent-import', 'folder');
  assert.equal(world.agents.rows().length, 1);
  world.events.length = 0;
  const { id } = await world.ask('import-agent', preview.token);
  const made = world.agents.store.get(id);
  assert.deepEqual([made.name, made.origin, made.approved, made.permissions, made.claudeConfigDir], ['Reviewer', 'import', false, {}, '']);
  assert.equal(made.slug, 'reviewer-2');
  const { actions, skillBook, memories } = world.agents.knowledge;
  assert.deepEqual(
    actions.list(id).map(({ name, prompt, opens, shortcut }) => [name, prompt, opens, shortcut]),
    [['Check', 'check it', 'session', '']],
  );
  const [skill] = skillBook.list(id);
  assert.deepEqual([skill.name, skill.on, skill.approvedHash, skill.body, skill.proposal.body], ['ship', false, '', '', 'Ship it.']);
  assert.deepEqual(
    memories.list(id).map(({ text, state }) => [text, state]),
    [['Small steps', 'proposed']],
  );
  assert.deepEqual(world.events.at(-1), ['agent-profiles-changed', id]);
  assert.match((await world.ask('import-agent', preview.token)).error, /not kept any more/);
});

test('only the last five previews can still be imported', async (t) => {
  const world = setup(t);
  const agent = full(world);
  const { hash } = await world.ask('preview-agent-export', agent.id, false);
  world.chosen = (await world.ask('save-agent-export', agent.id, false, hash)).folder;
  const tokens = [];
  for (let at = 0; at < 6; at += 1) tokens.push((await world.ask('pick-agent-import', 'folder')).token);
  assert.match((await world.ask('import-agent', tokens[0])).error, /not kept any more/);
  assert.ok((await world.ask('import-agent', tokens[1])).id);
});

test('a subagent is read by its path only when a list showed it', async (t) => {
  const world = setup(t);
  const file = path.join(world.attached, '.claude', 'agents', 'helper.md');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '---\nname: helper\ndescription: Helps.\n---\n\nHelp.\n');
  assert.match((await world.ask('read-importable-subagent', file)).error, /cannot be read any more/);
  assert.deepEqual(await world.ask('get-importable-subagents', 'none'), []);
  const [listed] = await world.ask('get-importable-subagents', 'p1');
  assert.deepEqual([listed.name, listed.source], ['helper', 'lantern-infra']);
  assert.equal((await world.ask('read-importable-subagent', listed.path)).name, 'helper');
  world.chosen = file;
  assert.equal((await world.ask('pick-agent-import', 'file')).name, 'helper');
  assert.deepEqual(world.dialogs.at(-1)[1].filters, [{ name: 'Markdown', extensions: ['md'] }]);
});

test('the models Codex has decide which model an import keeps', async (t) => {
  for (const [catalog, kept] of [
    [{ readModelCatalog: () => [{ slug: 'gpt-6' }, { slug: 4 }] }, ''],
    [{ readModelCatalog: () => [{ slug: 'gpt-5' }] }, 'gpt-5'],
    [{ readModelCatalog: () => 'broken' }, 'gpt-5'],
    [null, 'gpt-5'],
  ]) {
    const world = setup(t, { catalog });
    const dir = temp(t);
    fs.writeFileSync(path.join(dir, 'agent.json'), JSON.stringify({ format: 'axiboard-agent', version: 1, name: 'A', cli: 'codex', model: 'gpt-5' }));
    world.chosen = dir;
    assert.equal((await world.ask('pick-agent-import', 'folder')).model, kept);
  }
});

// What a paired device asks (remote-agents-package.ts): the engine the wiring gave it, with a path it chose in place of
// the computer's dialogs, or with the text of a file it has.

/** What a device is answered. */
function device() {
  const api = createRemoteApi({ getHandler: () => null });
  return async (method, ...params) => {
    const answer = await api.call(method, params, null);
    return answer.error ? answer : plain(answer.result);
  };
}

test('a device saves the export it was shown in a folder it names, and reads it back from that folder', async (t) => {
  const world = setup(t);
  const ask = device();
  const agent = full(world);
  const { hash } = await world.ask('preview-agent-export', agent.id, true);
  const saved = await ask('save-agent-export-to', agent.id, true, hash, world.out);
  assert.deepEqual(saved, { ok: true, folder: path.join(world.out, 'reviewer-agent') });
  const preview = await ask('read-agent-import', { kind: 'folder', path: saved.folder });
  assert.equal(preview.name, 'Reviewer');
  const { id } = await world.ask('import-agent', preview.token);
  assert.equal(world.agents.store.get(id).approved, false);
  assert.equal((await ask('read-agent-import', { kind: 'file', path: path.join(saved.folder, 'INSTRUCTIONS.md') })).error, 'This is not a subagent file: it has no name and no description.');
  assert.equal(world.dialogs.length, 0, 'no window of the computer opens');
});

test('a device writes nothing when the agent changed, or the folder is not one', async (t) => {
  const world = setup(t);
  const ask = device();
  const agent = full(world);
  const { hash } = await world.ask('preview-agent-export', agent.id, false);
  const file = path.join(world.root, 'notes.txt');
  fs.writeFileSync(file, 'x');
  for (const folder of [file, path.join(world.root, 'gone')]) assert.deepEqual(await ask('save-agent-export-to', agent.id, false, hash, folder), { error: 'Choose a folder that is there.' }, folder);
  assert.match((await ask('save-agent-export-to', agent.id, true, hash, world.out)).error, /changed since this preview/, 'with the memory, which was not shown');
  world.agents.update(agent.id, { instructions: 'Something else.' });
  assert.match((await ask('save-agent-export-to', agent.id, false, hash, world.out)).error, /changed since this preview/);
  for (const bad of [
    [agent.id, false, 'abc', world.out],
    [agent.id, false, hash, 'out'],
    [agent.id, 'no', hash, world.out],
    [agent.id, false, hash],
  ])
    assert.match((await ask('save-agent-export-to', ...bad)).error, /Wrong parameter/, JSON.stringify(bad));
  assert.deepEqual(fs.readdirSync(world.out), []);
});

test('a device sends the text of a subagent file it has, with the limits of a file of the computer', async (t) => {
  const world = setup(t);
  const ask = device();
  const text = '---\nname: helper\ndescription: Helps.\ntools: Bash\n---\n\nHelp.\n';
  const preview = await ask('read-agent-import-text', { name: 'helper.md', text });
  assert.deepEqual([preview.name, preview.role, preview.cli], ['helper', 'Helps.', 'claude']);
  assert.ok(preview.files.some((file) => file.text.includes('Help.')));
  assert.match(preview.notes.join(' '), /Not imported: tools/);
  const { id } = await world.ask('import-agent', preview.token);
  assert.equal(world.agents.store.get(id).instructions, 'Help.');
  assert.deepEqual(await ask('read-agent-import-text', { name: 'helper.txt', text }), { error: 'A subagent is a .md file.' });
  // As many characters as a file may have bytes, and twice as many bytes.
  const most = require(paths.file('src/main/agents/agent-package-read.ts')).MOST_BYTES.subagent;
  assert.deepEqual(await ask('read-agent-import-text', { name: 'big.md', text: '\u00e8'.repeat(most) }), { error: 'big.md is too large.' });
  for (const bad of [{ name: 'a/helper.md', text }, { name: 'a\\helper.md', text }, { name: 'helper.md\0', text }, { name: '', text }, { name: 'helper.md', text: 'x'.repeat(most + 1) }, { name: 'helper.md' }, { name: 'helper.md', text, path: '/x' }])
    assert.match((await ask('read-agent-import-text', bad)).error, /Wrong parameter/, JSON.stringify(bad).slice(0, 80));
});

test('a device names a folder or a file by its full path, and nothing else', async (t) => {
  const world = setup(t);
  const ask = device();
  for (const bad of [{ kind: 'link', path: world.out }, { kind: 'folder', path: 'out' }, { kind: 'folder' }, { kind: 'folder', path: world.out, hidden: true }]) assert.match((await ask('read-agent-import', bad)).error, /Wrong parameter/, JSON.stringify(bad));
  assert.match((await ask('read-agent-import', { kind: 'folder', path: path.join(world.out, 'gone') })).error, /is not a folder, or is a link/);
});

test('a folder that does not answer is not read on the main thread', async (t) => {
  const world = setup(t);
  const ask = device();
  const agent = full(world);
  const { hash } = await world.ask('preview-agent-export', agent.id, false);
  t.mock.method(fs.promises, 'readdir', () => new Promise(() => {}));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const asked = [ask('read-agent-import', { kind: 'folder', path: world.out }), ask('read-agent-import', { kind: 'file', path: path.join(world.attached, 'helper.md') }), ask('save-agent-export-to', agent.id, false, hash, world.project)];
  t.mock.timers.tick(5000);
  for (const answer of await Promise.all(asked)) assert.match(answer.error, /This folder is not answering/);
});
