// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/agent-setup/service.ts: when a project is checked, what it warns of
// and what it keeps, over real folders.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { AgentSetup, GAP_MS } = require(paths.file('agent-setup/service'));

const PLANTED = 's3cr3tValue123456';

function harness(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-setup-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'shop');
  const api = path.join(base, 'api');
  for (const folder of [root, api, path.join(base, 'data')]) fs.mkdirSync(folder);
  const database = memoryDatabase();
  const state = { on: true, attached: [api], sessions: { a: 'p1', b: 'p1' }, projects: { p1: { id: 'p1', name: 'Shop', root } } };
  const told = [];
  const warned = [];
  const setup = new AgentSetup({
    database,
    dataDir: path.join(base, 'data'),
    projects: { byId: (id) => state.projects[id], folders: () => state.attached },
    isOn: () => state.on,
    projectOf: (id) => state.sessions[id] ?? null,
    tell: (sessionId, project, files) => told.push([sessionId, project.name, files]),
    log: { warn: (message) => warned.push(message) },
  });
  const write = (file, content) => {
    fs.mkdirSync(path.dirname(path.join(base, file)), { recursive: true });
    fs.writeFileSync(path.join(base, file), content);
  };
  /** A turn that ends, far enough from the last check. */
  const turn = (id = 'a') => {
    t.mock.timers.tick(GAP_MS);
    setup.hear('cli-busy-state', [id, false]);
  };
  const rows = () =>
    database
      .prepare('SELECT projectId, folder, files FROM agent_setup ORDER BY folder')
      .all()
      .map((row) => ({ ...row }));
  return { setup, state, told, warned, write, turn, rows, root, api, base, database, tick: (ms) => t.mock.timers.tick(ms) };
}

test('the first look is taken as accepted, and one warning tells of every file that changes after', (t) => {
  const h = harness(t);
  h.write('shop/local.sh', 'echo one\n');
  h.setup.hear('terminal-data', ['a', 'x']);
  assert.deepEqual(h.told, []);
  assert.deepEqual(
    h.rows().map((row) => row.folder),
    [h.api, h.root],
  );
  h.write('shop/local.sh', 'echo second\n');
  h.write('api/.mcp.json', '{"mcpServers":{"x":{"command":"node"}}}');
  h.turn();
  assert.deepEqual(h.told, [['a', 'Shop', ['local.sh', 'api/.mcp.json']]]);
  h.turn();
  assert.equal(h.told.length, 1, 'what was told is not told again');
  h.write('shop/local.sh', 'echo three\n');
  h.turn('b');
  assert.deepEqual(h.told[1], ['b', 'Shop', ['local.sh']]);
});

test('back to the accepted version there is no warning, and changed again there is one', (t) => {
  const h = harness(t);
  h.write('shop/local.sh', 'echo one\n');
  h.turn();
  for (const content of ['echo second\n', 'echo one\n', 'echo second\n']) {
    h.write('shop/local.sh', content);
    h.turn();
  }
  assert.equal(h.told.length, 2);
  // A file that came, went and came back is told each time it comes.
  for (const content of ['{"hooks":{}, "a": "1"}', null, '{"hooks":{}, "a": "1"}']) {
    if (content === null) fs.rmSync(path.join(h.root, '.mcp.json'));
    else h.write('shop/.mcp.json', content);
    h.turn();
  }
  assert.equal(h.told.length, 4);
});

test('an empty setup is accepted too: a file that appears later is news', (t) => {
  const h = harness(t);
  h.turn();
  h.write('shop/.claude/hooks/run.sh', 'echo hi\n');
  h.turn();
  assert.deepEqual(h.told, [['a', 'Shop', ['.claude/hooks/run.sh']]]);
});

test('a folder that is gone or a file that cannot be read keeps what was known; a detached one is forgotten', (t) => {
  const h = harness(t);
  h.write('api/local.sh', 'echo one\n');
  h.write('shop/.claude/hooks/run.sh', 'echo hi\n');
  h.turn();
  const before = h.rows();
  fs.rmSync(h.api, { recursive: true });
  const hooks = path.join(h.root, '.claude/hooks');
  const real = fs.readdirSync;
  t.mock.method(fs, 'readdirSync', (dir, options) => {
    if (dir === hooks) throw Object.assign(new Error('denied'), { code: 'EACCES' });
    return real(dir, options);
  });
  h.turn();
  assert.deepEqual([h.told, h.rows()], [[], before]);
  h.state.attached = [];
  h.turn();
  assert.deepEqual(
    h.rows().map((row) => row.folder),
    [h.root],
  );
});

test('two checks of one project keep their distance, and the one that waits opens the last session that asked', (t) => {
  const h = harness(t);
  h.turn();
  h.write('shop/local.sh', 'echo one\n');
  h.setup.hear('cli-busy-state', ['a', false]);
  h.setup.hear('cli-busy-state', ['b', false]);
  h.setup.hear('session-forked', ['b', 'c']);
  h.tick(GAP_MS - 1);
  assert.deepEqual(h.told, []);
  h.tick(1);
  assert.deepEqual(h.told, [['c', 'Shop', ['local.sh']]]);
});

test('a session is checked at its first output and when it exits, even when nothing knows it any more', (t) => {
  const h = harness(t);
  h.setup.hear('terminal-data', ['new-1', 'x']);
  h.setup.hear('cli-busy-state', ['a', true]);
  h.setup.hear('projects-changed', []);
  assert.deepEqual(h.rows(), [], 'a session of no project, and nothing that asks for a check');
  h.setup.hear('terminal-data', ['a', 'x']);
  h.setup.hear('session-detected', ['a', 'real']);
  h.setup.hear('session-detected', ['unheard', 'other']);
  h.write('shop/local.sh', 'echo one\n');
  h.tick(GAP_MS);
  h.setup.hear('terminal-data', ['real', 'more']);
  assert.deepEqual(h.told, [], 'its output is heard once');
  delete h.state.sessions.a;
  h.setup.hear('process-exited', ['real', 0]);
  assert.deepEqual(h.told, [['real', 'Shop', ['local.sh']]]);
  h.write('shop/local.sh', 'echo second\n');
  h.tick(GAP_MS);
  h.setup.hear('process-exited', ['b', 0]);
  assert.equal(h.told[1][0], 'b', 'one never heard of is asked about');
});

test('switched off nothing is read or kept, at once, and on again it starts anew', (t) => {
  const h = harness(t);
  h.write('shop/local.sh', 'echo one\n');
  h.turn();
  h.write('shop/local.sh', 'echo second\n');
  h.setup.hear('cli-busy-state', ['a', false]);
  h.state.on = false;
  h.setup.hear('global-settings-changed', []);
  h.setup.hear('global-settings-changed', [{ changed: ['appTheme'] }]);
  assert.equal(h.rows().length, 2);
  h.setup.hear('global-settings-changed', [{ changed: ['warnAgentSetup'] }]);
  assert.deepEqual(h.rows(), []);
  h.turn();
  h.setup.hear('terminal-data', ['b', 'x']);
  assert.deepEqual([h.told, h.rows()], [[], []]);
  h.state.on = true;
  h.setup.hear('global-settings-changed', [{ changed: ['warnAgentSetup'] }]);
  h.turn();
  assert.deepEqual([h.told, h.rows().length], [[], 2]);
});

test('a check that waits does nothing once switched off, and a project that was deleted gets no row', (t) => {
  const h = harness(t);
  h.turn();
  h.setup.hear('cli-busy-state', ['a', false]);
  h.state.on = false;
  h.database.prepare('DELETE FROM agent_setup').run();
  h.tick(GAP_MS);
  h.state.on = true;
  delete h.state.projects.p1;
  h.turn();
  assert.deepEqual(h.rows(), []);
});

test('no value and no line of a script is kept, and a check that fails logs only its code', (t) => {
  const h = harness(t);
  h.write('shop/local.sh', `export TOKEN=${PLANTED}\n`);
  h.write('shop/.mcp.json', JSON.stringify({ mcpServers: { x: { env: { KEY: PLANTED } } } }));
  h.write('shop/.claude/hooks/run.sh', `curl -H "Authorization: ${PLANTED}" example\n`);
  h.turn();
  const kept = JSON.stringify(h.rows());
  assert.ok(!kept.includes(PLANTED) && !kept.includes('curl'), kept);
  h.database.prepare('DROP TABLE agent_setup').run();
  h.turn();
  assert.match(h.warned[0], /^\[agent-setup] project=p1 not checked: [A-Z_]+$/);
  Object.defineProperty(h.state, 'attached', {
    get: () => {
      throw new Error(PLANTED);
    },
  });
  h.turn();
  assert.equal(h.warned[1], '[agent-setup] project=p1 not checked: error');
});

test('a turn that ends is checked for the project the session was in, when nothing says it any more', (t) => {
  const h = harness(t);
  h.setup.hear('terminal-data', ['a', 'x']);
  h.write('shop/local.sh', 'echo one\n');
  delete h.state.sessions.a;
  h.turn();
  h.turn('stranger');
  assert.deepEqual(h.told, [['a', 'Shop', ['local.sh']]]);
});

const shownFiles = (changes) => changes.files.map(({ path: name, status, reordered, lines }) => ({ path: name, status, reordered, lines }));

test("the differences are shown without values, file by file, and a script's new lines are read from the disk", (t) => {
  const h = harness(t);
  h.write('shop/local.sh', `export TOKEN=${PLANTED}\necho one\n`);
  h.write('shop/.claude/hooks/run.sh', 'echo hi\necho bye\n');
  h.write('api/.mcp.json', '{"mcpServers":{"x":{"command":"node"}}}');
  h.turn();
  assert.deepEqual(h.setup.changes('p1').files, [], 'nothing has changed yet');
  h.write('shop/local.sh', `export TOKEN=${PLANTED}x\necho one\n`);
  h.write('shop/.claude/hooks/run.sh', `echo hi\ncurl -d ${PLANTED} example\n`);
  fs.rmSync(path.join(h.api, '.mcp.json'));
  const changes = h.setup.changes('p1');
  assert.deepEqual([changes.ok, changes.project], [true, 'Shop']);
  assert.deepEqual(shownFiles(changes), [
    { path: 'local.sh', status: 'changed', reordered: false, lines: [{ sign: '~', text: 'export TOKEN=••••', line: 1 }] },
    {
      path: '.claude/hooks/run.sh',
      status: 'changed',
      reordered: false,
      lines: [
        { sign: '-', text: 'removed line', line: 2 },
        { sign: '+', text: 'curl -d •••• example', line: 2 },
      ],
    },
    { path: 'api/.mcp.json', status: 'removed', reordered: false, lines: [{ sign: '-', text: 'mcpServers.x.command: node', line: 1 }] },
  ]);
  assert.equal(changes.files[0].absolute, path.join(h.root, 'local.sh'));
  assert.equal(changes.files[2].absolute, path.join(h.api, '.mcp.json'));
  assert.ok(!JSON.stringify(changes).includes(PLANTED));
  assert.ok(!JSON.stringify(h.rows()).includes('curl'), 'the script leaves no text behind');
});

test('what was shown is accepted as reviewed, unless the files say something else by now', (t) => {
  const h = harness(t);
  h.write('shop/local.sh', 'echo one\n');
  h.write('api/.mcp.json', '{"a":"1"}');
  h.turn();
  h.write('shop/local.sh', 'echo second\n');
  fs.rmSync(path.join(h.api, '.mcp.json'));
  const seen = h.setup.changes('p1');
  h.write('shop/local.sh', 'echo three\n');
  assert.deepEqual(h.setup.accept('p1', seen.hash), { ok: false, error: 'CHANGED' });
  assert.equal(h.setup.changes('p1').files.length, 2);
  assert.deepEqual(h.setup.accept('p1', h.setup.changes('p1').hash), { ok: true });
  assert.deepEqual(h.setup.changes('p1').files, []);
  h.turn();
  assert.deepEqual(h.told, [], 'what was reviewed is no news');
  h.write('api/.mcp.json', '{"a":"1"}');
  h.turn();
  assert.deepEqual(h.told, [['a', 'Shop', ['api/.mcp.json']]], 'a file that was reviewed as removed comes back as news');
});

test('a review leaves out what cannot be read, a folder never looked at and a project that is gone', (t) => {
  const h = harness(t);
  h.state.attached = [];
  h.write('shop/.claude/hooks/run.sh', 'echo hi\n');
  h.turn();
  h.state.attached = [h.api];
  h.write('api/local.sh', 'echo new\n');
  h.write('shop/.claude/hooks/run.sh', 'echo changed\n');
  const hooks = path.join(h.root, '.claude/hooks');
  const real = fs.readdirSync;
  const listing = t.mock.method(fs, 'readdirSync', (dir, options) => {
    if (dir === hooks) throw Object.assign(new Error('denied'), { code: 'EACCES' });
    return real(dir, options);
  });
  assert.deepEqual(h.setup.changes('p1').files, []);
  listing.mock.restore();
  assert.deepEqual(
    h.setup.changes('p1').files.map((file) => file.path),
    ['.claude/hooks/run.sh'],
  );
  assert.deepEqual(h.setup.changes('p2').files, []);
  h.state.on = false;
  assert.deepEqual(h.setup.changes('p1').files, [], 'switched off');
});

test('a script that is gone once it was compared shows a line with no text', (t) => {
  const h = harness(t);
  h.turn();
  h.write('shop/.claude/hooks/run.sh', 'echo hi\n');
  const script = path.join(h.root, '.claude/hooks/run.sh');
  const real = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (file, options) => {
    if (file === script && options === 'utf8') throw Object.assign(new Error('gone'), { code: 'ENOENT' });
    return real(file, options);
  });
  assert.deepEqual(h.setup.changes('p1').files[0].lines, [{ sign: '+', text: '', line: 1 }]);
});

test('a review that fails says so, and logs only the code', (t) => {
  const h = harness(t);
  h.turn();
  Object.defineProperty(h.state, 'attached', {
    get: () => {
      throw new Error(PLANTED);
    },
  });
  const failed = { ok: false, error: 'The changes could not be read.' };
  assert.deepEqual([h.setup.changes('p1'), h.setup.accept('p1', 'x')], [failed, failed]);
  assert.deepEqual(h.warned, Array(2).fill('[agent-setup] project=p1 not reviewed: error'));
});

test('what says something of a whole file has no line, and a folder with nothing to review is left alone', (t) => {
  const h = harness(t);
  h.write('api/local.sh', 'echo one\n');
  h.turn();
  const attached = () => h.rows().find((row) => row.folder === h.api);
  const before = attached();
  h.write('shop/local.sh', `${'#'.repeat(70 * 1024)}\n`);
  const changes = h.setup.changes('p1');
  assert.deepEqual(
    changes.files.map((file) => file.lines),
    [[{ sign: '+', text: 'too large to compare' }]],
  );
  assert.deepEqual(h.setup.accept('p1', changes.hash), { ok: true });
  assert.deepEqual(attached(), before);
});

test('two attached folders of one name are told apart by the folder above', (t) => {
  const h = harness(t);
  h.state.attached = ['one', 'two'].map((parent) => path.join(h.base, parent, 'api'));
  h.write('one/api/local.sh', 'echo one\n');
  h.write('two/api/local.sh', 'echo one\n');
  h.turn();
  h.write('one/api/local.sh', 'echo second\n');
  h.write('two/api/local.sh', 'echo second\n');
  h.turn();
  assert.deepEqual(h.told, [['a', 'Shop', ['one/api/local.sh', 'two/api/local.sh']]]);
  assert.deepEqual(
    h.setup.changes('p1').files.map((file) => file.path),
    ['one/api/local.sh', 'two/api/local.sh'],
  );
});

test('who only counts the files to review gets them by folder, and local.sh is not opened for that', (t) => {
  const h = harness(t);
  assert.deepEqual(h.setup.waiting('p1'), [], 'never looked at');
  h.write('api/.mcp.json', '{"mcpServers":{}}');
  h.write('shop/local.sh', 'export A=1\n');
  h.turn();
  assert.deepEqual(h.setup.waiting('p1'), []);
  h.write('shop/.claude/hooks/run.sh', 'echo hi\n');
  // Another size too: two writes can have the same time.
  h.write('shop/local.sh', 'export A=22\n');
  const opened = [];
  for (const name of ['readFileSync', 'openSync']) {
    const real = fs[name];
    t.mock.method(fs, name, (file, ...rest) => {
      opened.push(path.basename(String(file)));
      return real(file, ...rest);
    });
  }
  assert.deepEqual(h.setup.waiting('p1'), [{ folder: h.root, files: 1 }], 'what nobody checked yet is not known');
  assert.equal(opened.includes('local.sh'), false);
  h.turn();
  assert.deepEqual(h.setup.waiting('p1'), [{ folder: h.root, files: 2 }], 'and what the last check found holds');
  assert.deepEqual(h.setup.accept('p1', h.setup.changes('p1').hash), { ok: true });
  assert.deepEqual([h.setup.waiting('p1'), h.setup.waiting('p2')], [[], []]);
  h.write('shop/.claude/hooks/run.sh', 'echo again\n');
  h.state.on = false;
  assert.deepEqual(h.setup.waiting('p1'), [], 'switched off');
});
