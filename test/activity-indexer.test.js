// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions read in the indexing worker (src/workers/index-sessions.ts) and the
// indexer that asks for them (src/main/session-indexer.ts). db.ts opens its database
// under Electron's ABI when it loads, so the checks run in a process of Electron's,
// in a temporary home: no session of the person who runs them is read.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

/** Runs `script` under Electron with a data folder and a home of its own; `ALL ASSERTIONS RAN` is what it prints at its end. */
function underElectron(script) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-activity-index-'));
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    AXIBOARD_DATA_DIR: path.join(dir, 'data'),
    HOME: home,
    USERPROFILE: home,
    CODEX_HOME: path.join(home, '.codex'),
    XDG_DATA_HOME: path.join(home, '.local', 'share'),
  };
  for (const name of ['CLAUDE_CONFIG_DIR', 'OPENCODE_DB']) delete env[name];
  try {
    const result = spawnSync(
      require('electron'),
      [
        '-e',
        `
      const assert = require('node:assert/strict');
      const fs = require('node:fs');
      const path = require('node:path');
      const { Worker } = require('node:worker_threads');
      const appPaths = require(${JSON.stringify(srcPaths.file('src/main/app-paths'))});
      const db = require(${JSON.stringify(srcPaths.file('db'))});
      const root = path.join(process.env.AXIBOARD_DATA_DIR, 'projects');
      // The sessions run in /test/<folder>: only those of a project are read.
      db.insertProject({ id: 'p1', name: 'Test', slug: 'test', root: '/test', created: 'c', modified: 'c' });
      const T = n => '2026-12-01T10:00:' + String(n).padStart(2, '0') + '.000Z';
      const lines = (folder, id, commands) => [
        { type: 'user', cwd: '/test/' + folder, timestamp: T(0), message: { role: 'user', content: 'hello ' + folder } },
        ...commands.flatMap((command, i) => [
          { type: 'assistant', timestamp: T(1 + i * 2), message: { content: [{ type: 'tool_use', id: id + i, name: 'Bash', input: { command } }] } },
          { type: 'user', timestamp: T(2 + i * 2), message: { content: [{ type: 'tool_result', tool_use_id: id + i, content: 'ok' }] } },
        ]),
      ].map(line => JSON.stringify(line) + '\\n').join('');
      const write = (folder, commands) => {
        fs.mkdirSync(path.join(root, folder), { recursive: true });
        fs.writeFileSync(path.join(root, folder, folder + '.jsonl'), lines(folder, folder, commands));
      };
      const actions = () => db.database.prepare('SELECT sessionId, tool, target, state FROM activity_actions ORDER BY sessionId, id').all().map(row => ({ ...row }));
      // A worker that is only waiting for a request does not keep this process alive.
      const alive = setInterval(() => {}, 1000);
      (async () => {
        ${script}
        clearInterval(alive);
        console.log('ALL ASSERTIONS RAN');
      })().catch(err => { console.error(err); process.exit(1); });
    `,
      ],
      { cwd: path.join(__dirname, '..'), env, encoding: 'utf8', timeout: 60_000 },
    );
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    assert.match(result.stdout, /ALL ASSERTIONS RAN/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('the indexing worker reads the actions of the folders it indexed, once, and of every session when asked', () => {
  underElectron(`
    write('one', ['ls', 'pwd']);
    write('two', ['make']);
    const worker = new Worker(appPaths.worker('index-sessions'), { workerData: { projectsDir: root } });
    const ask = request => new Promise((resolve, reject) => {
      const onMessage = (message) => { if (message.type === 'done') { worker.off('message', onMessage); resolve(message); } };
      worker.on('message', onMessage);
      worker.once('error', reject);
      worker.postMessage(request);
    });
    const none = await ask({ activity: 'found' });
    assert.deepEqual([none.count, none.changed, none.activity], [0, false, { read: 0, left: 0 }], 'nothing is said to have changed yet');
    const indexed = await ask({ folders: ['one', 'two'], force: true, pauseMs: 1 });
    assert.equal(indexed.error, undefined);
    assert.equal(indexed.activity, undefined, 'the sessions come first, and the actions are asked for apart');
    const read = await ask({ activity: 'found' });
    assert.deepEqual(read.activity, { read: 2, left: 0 });
    assert.deepEqual(actions(), [
      { sessionId: 'one', tool: 'Bash', target: 'ls', state: 'ok' }, { sessionId: 'one', tool: 'Bash', target: 'pwd', state: 'ok' }, { sessionId: 'two', tool: 'Bash', target: 'make', state: 'ok' },
    ]);
    assert.deepEqual((await ask({ activity: 'found' })).activity, { read: 0, left: 0 });
    assert.deepEqual((await ask({ activity: 'all' })).activity, { read: 0, left: 0 }, 'all of them, and none has changed');
    // One of them grows: its folder is noted by the pass over it, and the next reading finds only what was added.
    fs.appendFileSync(path.join(root, 'one', 'one.jsonl'), lines('one', 'more', ['git status']).split('\\n').slice(1).join('\\n'));
    await ask({ folders: ['one'], force: true, pauseMs: 1 });
    assert.deepEqual((await ask({ activity: 'found' })).activity, { read: 1, left: 0 });
    assert.deepEqual(actions().map(row => row.target), ['ls', 'pwd', 'git status', 'make']);
    // The index of everything read again from the start, the sessions kept and no action twice.
    db.database.prepare('DELETE FROM activity_files').run();
    db.database.prepare('DELETE FROM activity_actions').run();
    assert.deepEqual((await ask({ activity: 'all' })).activity, { read: 2, left: 0 });
    assert.equal(actions().length, 4);
    await worker.terminate();
  `);
});

test('the indexer reads the actions after the sessions, tells how it went, and leaves the titles of a CLI alone', () => {
  underElectron(`
    const { SessionIndexer } = require(${JSON.stringify(srcPaths.file('session-indexer'))});
    db.setSetting('global', { disabledHarnesses: ['codex', 'opencode'] });
    write('one', ['ls']);
    write('two', ['pwd', 'make']);
    const progress = [];
    const errors = [];
    const indexer = new SessionIndexer({ projectsDir: root, onActivity: p => progress.push(p), onError: err => errors.push(String(err)) });
    const until = async (condition, what) => {
      for (let waited = 0; !condition(); waited += 20) {
        assert.ok(waited < 60_000, 'not in time: ' + what);
        await new Promise(resolve => setTimeout(resolve, 20));
      }
    };
    await indexer.populate();
    await until(() => progress.length > 0 && progress.at(-1).left === 0, 'the actions are read');
    assert.deepEqual(progress.at(-1), { read: 2, left: 0 });
    assert.deepEqual(actions().map(row => row.target), ['ls', 'pwd', 'make']);
    const told = progress.length;
    await indexer.titles('claude');
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.equal(progress.length, told, 'the titles of a CLI start no reading of actions');
    // The job of the actions itself tells how it went and starts another only when something is left.
    const calls = [];
    indexer.activity = (...args) => { calls.push(args); return Promise.resolve({}); };
    const job = (args = {}) => ({ key: 'x', args, promise: Promise.resolve(), resolve() {} });
    indexer.readActions(job(), { activity: { read: 5, left: 0 } });
    indexer.readActions(job(), { activity: { read: 5, left: 3 } });
    indexer.readActions(job(), { changed: true });
    indexer.readActions(job(), { error: 'it broke', activity: { read: 1, left: 9 } });
    indexer.readActions(job({ harnessId: 'claude' }), { count: 0 });
    assert.deepEqual(progress.slice(told), [{ read: 5, left: 0 }, { read: 5, left: 3 }]);
    assert.equal(calls.length, 2, 'once for what is left and once for a pass over the sessions');
    // A callback that throws does not stop the job.
    indexer.onActivity = () => { throw new Error('the callback failed'); };
    const printed = console.error;
    console.error = () => {};
    indexer.readActions(job(), { activity: { read: 1, left: 0 } });
    console.error = printed;
    assert.deepEqual(errors, []);
    await indexer.close();
  `);
});

test('without a callback the indexer reads no actions', () => {
  underElectron(`
    const { SessionIndexer } = require(${JSON.stringify(srcPaths.file('session-indexer'))});
    db.setSetting('global', { disabledHarnesses: ['codex', 'opencode'] });
    write('one', ['ls']);
    const indexer = new SessionIndexer({ projectsDir: root, onError: () => {} });
    await indexer.populate();
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.deepEqual(actions(), []);
    await indexer.close();
  `);
});
