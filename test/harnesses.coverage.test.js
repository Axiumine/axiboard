// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The harnesses of the three CLIs where the other harness tests do not go: a folder list and a project folder of the
// first, the files a rollout lives in and the title index of the second, and the database of the third when the
// built-in sqlite module is missing.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const Module = require('node:module');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const claude = require(srcPaths.file('harnesses/claude'));
const codex = require(srcPaths.file('harnesses/codex'));
const opencode = require(srcPaths.file('harnesses/opencode'));
const encodeProjectPath = require(srcPaths.file('encode-project-path')).encodeProjectPath;

const dirs = [];
const saved = {};
function tmp() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-cov-')));
  dirs.push(dir);
  return dir;
}
function setEnv(key, value) {
  if (!(key in saved)) saved[key] = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

afterEach(() => {
  mock.restoreAll();
  opencode.closeDb();
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    delete saved[key];
  }
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

test('the project folders of the first CLI are the directories of its projects folder, without .git', () => {
  const home = tmp();
  mock.method(os, 'homedir', () => home);
  assert.deepEqual(claude.listFolders(), [], 'no projects folder yet');
  const root = path.join(home, '.claude', 'projects');
  fs.mkdirSync(path.join(root, '-work-app'), { recursive: true });
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, 'a-file'), 'x');
  assert.deepEqual(claude.listFolders(), ['-work-app']);
  assert.equal(claude.folderForProject('/work/app'), encodeProjectPath('/work/app'));
  assert.deepEqual(claude.listTranscripts(path.join(root, 'missing')), []);
});

test('a rollout of the second CLI is in a day folder; what is not there lists nothing and has no project folder', () => {
  const home = tmp();
  setEnv('CODEX_HOME', home);
  assert.equal(codex.folderForProject('/work/app'), null);
  assert.equal(codex.deriveProjectPath('/some/folder', '2026/01/01'), null);
  assert.deepEqual(codex.listFolders(), []);
  assert.deepEqual(codex.listTranscripts(path.join(home, 'sessions', 'nowhere')), []);
  assert.equal(codex.readSessionFile(path.join(home, 'rollout-2026-01-01T00-00-00-0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b.jsonl'), 'codex/2026/01/01'), null);
});

test('a title index that cannot be read leaves the titles as they are; a missing one is empty', () => {
  const home = tmp();
  setEnv('CODEX_HOME', home);
  assert.deepEqual([...codex.readSessionTitles()], []);
  const file = path.join(home, 'not-a-folder');
  fs.writeFileSync(file, 'x');
  setEnv('CODEX_HOME', file);
  assert.equal(codex.readSessionTitles(), null);
});

function makeOpencodeDb(file) {
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE session_v2 (
    id text PRIMARY KEY, project_id text NOT NULL, workspace_id text, parent_id text, fork_session_id text, slug text NOT NULL,
    directory text NOT NULL, path text, title text, version text NOT NULL, time_created integer NOT NULL, time_updated integer NOT NULL,
    time_busy integer, time_idle integer, idle_outcome text, time_archived integer
  )`);
  db.exec('CREATE TABLE session_message (id text PRIMARY KEY, session_id text NOT NULL, type text NOT NULL, seq integer NOT NULL, time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL)');
  db.prepare("INSERT INTO session_v2 (id, project_id, slug, directory, version, time_created, time_updated) VALUES ('ses_a', 'p1', 's', '/w', '2.3.2', 1, 1)").run();
  db.close();
}

/**
 * Makes `require('node:sqlite')` fail with `code` while `fn` runs, and `require('better-sqlite3')` (built for
 * Electron, not for this Node) a class that opens the file with the built-in module and notes what it was given.
 */
function withoutBuiltinSqlite(code, fn, opened = []) {
  const load = Module._load;
  Module._load = function patched(request, ...rest) {
    if (request === 'node:sqlite') throw Object.assign(new Error('no node:sqlite here'), { code });
    if (request === 'better-sqlite3') {
      return class FakeDatabase {
        constructor(file, options) {
          opened.push([file, options]);
          return new DatabaseSync(file, { readOnly: true });
        }
      };
    }
    return Reflect.apply(load, this, [request, ...rest]);
  };
  try {
    return fn();
  } finally {
    Module._load = load;
  }
}

test('the third CLI database is read with better-sqlite3 where the built-in module is missing', () => {
  const dir = tmp();
  const file = path.join(dir, 'opencode.db');
  makeOpencodeDb(file);
  setEnv('OPENCODE_DB', file);
  for (const code of ['ERR_UNKNOWN_BUILTIN_MODULE', 'MODULE_NOT_FOUND']) {
    opencode.closeDb();
    const opened = [];
    assert.deepEqual(
      withoutBuiltinSqlite(code, () => opencode.listFolders(), opened),
      ['opencode/p1'],
      code,
    );
    assert.deepEqual(opened, [[file, { readonly: true, fileMustExist: true, timeout: 500 }]]);
  }
});

test('any other failure to open the database is not taken for a missing module', () => {
  const dir = tmp();
  const file = path.join(dir, 'opencode.db');
  makeOpencodeDb(file);
  setEnv('OPENCODE_DB', file);
  opencode.closeDb();
  const opened = [];
  const result = withoutBuiltinSqlite(
    'EACCES',
    () => {
      try {
        return opencode.listFolders();
      } catch (err) {
        return err;
      }
    },
    opened,
  );
  assert.deepEqual(opened, [], 'better-sqlite3 is not tried');
  assert.ok(Array.isArray(result) || result.code === 'EACCES');
});

test('a question tool call that carries no list of questions is shown as it came, and a list gets multiSelect', () => {
  const T0 = Date.parse('2026-11-21T10:00:00.000Z');
  const call = (input) =>
    opencode.toViewerEntries([
      {
        type: 'assistant',
        seq: 1,
        time_created: T0,
        data: { time: { created: T0, completed: T0 + 1 }, agent: 'build', model: { id: 'm', providerID: 'p' }, content: [{ type: 'tool', id: 'c', name: 'question', state: { status: 'running', input } }] },
      },
    ])[0].message.content[0];
  assert.deepEqual(call({ questions: 'none' }), { type: 'tool_use', id: 'c', name: 'AskUserQuestion', input: { questions: 'none' } });
  assert.deepEqual(call({ header: 'h' }).input, { header: 'h', questions: undefined });
  assert.deepEqual(call({ questions: [{ question: 'q', multiple: false }] }).input.questions, [{ question: 'q', multiSelect: false }]);
});
