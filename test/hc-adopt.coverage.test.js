// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What test/hc-adopt.test.js and test/hc-adopt-forks.test.js leave out of src/main/app/hc-adopt.ts: the folder
// snapshot of a Claude session, the ids that are real, the kept tools, the code graph of an OpenCode session, and
// the sessions that cannot be picked up.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHcAdopt } = require(srcPaths.file('src/main/app/hc-adopt.ts'));

function build(over = {}) {
  const calls = { relabel: [], graph: [], warn: [], error: [], info: [], watch: [], claimed: [], activity: [] };
  const context = {
    path,
    fs,
    process: { platform: 'linux' },
    PROJECTS_DIR: '/nonexistent',
    DEFAULT_HARNESS: 'claude',
    readHead: () => '',
    encodeProjectPath: (p) => p.replace(/\//g, '-'),
    getHarness: (id) => ({ id }),
    getMeta: () => null,
    getCachedSession: () => null,
    createTerminalActivity: (options) => {
      calls.activity.push(options);
      return { options };
    },
    startTerminalActivitySweep: () => {},
    activeSessions: new Map(),
    claimSessionId: (id) => calls.claimed.push(id),
    wireSessionPty: () => {},
    opencodeTools: { adopted: (id, session, labels, options) => calls.graph.push({ id, graph: options.graph }), state: () => null },
    adoptMcpServer: () => null,
    knowledge: { sessionLaunch: () => ({ opencodeServer: { url: 'http://graph' } }) },
    log: { info: (...a) => calls.info.push(a.join(' ')), warn: (...a) => calls.warn.push(a.join(' ')), error: (...a) => calls.error.push(a.join(' ')) },
    hcEngine: { list: async () => [], adopt: async () => ({ relabel: (labels) => calls.relabel.push(labels) }) },
    ...over,
  };
  return { api: createHcAdopt(() => context), context, calls };
}

test('claudeFolderSnapshot lists the transcripts of a folder and reads the slug of the session', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-hc-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.jsonl'), '');
    fs.writeFileSync(path.join(dir, 'notes.txt'), '');
    const head = '\n{"type":"user"}\n{"slug":"calm-fox"}\n{"slug":"later"}\n';
    const { api } = build({ PROJECTS_DIR: dir, readHead: () => head });
    const snapshot = api.claudeFolderSnapshot(null, 'a');
    assert.deepEqual([...snapshot.known], ['a.jsonl']);
    assert.equal(snapshot.slug, 'calm-fox');

    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-hc-other-'));
    try {
      fs.writeFileSync(path.join(other, 'b.jsonl'), '');
      assert.deepEqual([...api.claudeFolderSnapshot(other, 'b').known], ['b.jsonl'], 'an account folder is a whole path');
    } finally {
      fs.rmSync(other, { recursive: true, force: true });
    }
    assert.deepEqual([...api.claudeFolderSnapshot('-no-such-folder', 'a').known], [], 'a folder that is not there');
    assert.equal(build({ readHead: () => '{"type":"user"}\n' }).api.claudeFolderSnapshot(null, 'a').slug, null, 'no slug in the head');
    assert.equal(build({ readHead: () => 'not json' }).api.claudeFolderSnapshot(null, 'a').slug, null, 'a head that is no JSON');
    assert.equal(
      build({
        readHead: () => {
          throw new Error('gone');
        },
      }).api.claudeFolderSnapshot(null, 'a').slug,
      null,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('adoptedIdIsReal: a transcript of that name, or a cached session, makes the id real', () => {
  assert.equal(build().api.adoptedIdIsReal(new Set(['s1.jsonl']), 's1'), true);
  assert.equal(build({ getCachedSession: () => ({ folder: 'x' }) }).api.adoptedIdIsReal(new Set(), 's1'), true);
  assert.equal(build().api.adoptedIdIsReal(new Set(), 's1'), false);
  assert.equal(
    build({
      getCachedSession: () => {
        throw new Error('cache');
      },
    }).api.adoptedIdIsReal(new Set(), 's1'),
    false,
  );
});

test('claimKnownClaudeId claims the id of a Claude session that is neither resumed nor waiting', () => {
  const { api, calls } = build();
  api.claimKnownClaudeId('a', { runtime: 'claude' });
  api.claimKnownClaudeId('b', { runtime: 'claude' }, { resumed: true });
  api.claimKnownClaudeId('c', { runtime: 'codex' });
  api.claimKnownClaudeId('d', { runtime: 'claude', pendingLaunch: {} });
  assert.deepEqual(calls.claimed, ['a']);
});

test('claimKeptClaudeIds and recordedIds read the labels of every record', () => {
  const { api, calls } = build();
  api.claimKeptClaudeIds([
    { cwd: '/', labels: { sid: 'k1' } },
    { cwd: '/', labels: { sid: 'k2', runtime: 'claude' } },
    { cwd: '/', labels: { sid: 'k3', kind: 'terminal' } },
    { cwd: '/', labels: { sid: 'k4', runtime: 'codex' } },
    { cwd: '/', labels: { sid: 'k5', pendingSpawnedAt: '1' } },
    { cwd: '/' },
    {
      cwd: '/',
      get labels() {
        throw new Error('unreadable');
      },
    },
  ]);
  assert.deepEqual(calls.claimed, ['k1', 'k2']);

  assert.equal(api.recordedIds(null), null);
  assert.deepEqual(api.recordedIds([]), []);
  assert.deepEqual(
    api.recordedIds([
      { cwd: '/', labels: { launchId: 'l1', sid: 's1' } },
      { cwd: '/', labels: { sid: 's2' } },
    ]),
    ['l1', 's1', 's2'],
  );
  assert.equal(api.recordedIds([{ cwd: '/', labels: { launchId: '' } }]), null, 'a launch id that is empty');
  assert.equal(api.recordedIds([{ cwd: '/', labels: {} }]), null, 'no id at all');
  assert.equal(
    api.recordedIds([
      {
        cwd: '/',
        get labels() {
          throw new Error('unreadable');
        },
      },
    ]),
    null,
  );
  let reads = 0;
  const flaky = {
    cwd: '/',
    get labels() {
      reads += 1;
      if (reads === 2) throw new Error('second read');
      return { launchId: 'l9' };
    },
  };
  assert.deepEqual(api.recordedIds([flaky]), ['l9'], 'the launch id is enough');
});

test('keptTools keeps a launch id and a token hash that is 64 hex digits, nothing else', () => {
  const { api } = build();
  const hash = 'ab'.repeat(32);
  assert.deepEqual(api.keptTools({ launchId: 'l1', tokenHash: hash }), { launchId: 'l1', tokenHash: hash });
  assert.deepEqual(api.keptTools({ tokenHash: 'short' }), { launchId: null, tokenHash: null });
  assert.deepEqual(api.keptTools({ tokenHash: 42 }), { launchId: null, tokenHash: null });
  assert.deepEqual(api.keptTools({}), { launchId: null, tokenHash: null });
});

test('opencodeGraphFor gives the code graph of the project, or null, and logs a launch that fails', () => {
  assert.deepEqual(build().api.opencodeGraphFor('p1'), { url: 'http://graph' });
  assert.equal(build({ knowledge: { sessionLaunch: () => ({}) } }).api.opencodeGraphFor('p1'), null);
  const failing = build({
    knowledge: {
      sessionLaunch: () => {
        throw new Error('no graph');
      },
    },
  });
  assert.equal(failing.api.opencodeGraphFor(null), null);
  assert.deepEqual(failing.calls.warn, ['[knowledge] session launch no graph']);
});

const claudeRecord = (labels, extra = {}) => ({ address: 'a1', cwd: '/src/app', created_ms: 77, labels: { app: 'axiboard', sid: 'sid1', ...labels }, ...extra });

test('a Claude session of another account is looked for in that account, and a real id clears its waiting labels', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-hc-acc-'));
  try {
    fs.writeFileSync(path.join(dir, 'sid1.jsonl'), '');
    const { api, context, calls } = build({
      getCachedSession: () => ({ folder: dir }),
      readHead: () => '{"slug":"quiet-owl"}',
      getMeta: () => ({ projectId: 'p7', trackId: undefined }),
      accountWatch: { watch: (session) => calls.watch.push(session) },
    });
    context.hcEngine.list = async () => [claudeRecord({ pendingSpawnedAt: '5', pendingTag: 'tag1' })];
    await api.adoptHcSessions();
    const session = context.activeSessions.get('sid1');
    assert.equal(session.projectFolder, dir);
    assert.deepEqual([...session.knownJsonlFiles], ['sid1.jsonl']);
    assert.equal(session.sessionSlug, 'quiet-owl');
    assert.equal(session.pendingLaunch, null, 'the id is real: not waiting');
    assert.deepEqual(calls.relabel, [{ pendingTag: '', pendingSpawnedAt: '' }]);
    assert.deepEqual([session.projectId, session.trackId], ['p7', null]);
    assert.equal(session._openedAt, 77, 'no openedAt label: the record creation');
    assert.equal(calls.watch.length, 1);
    assert.deepEqual(calls.claimed, ['sid1'], 'its id is real, so it is claimed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a session whose labels cannot be cleared still comes up, and a waiting one keeps its tag', async () => {
  const bad = build({ getCachedSession: () => ({ folder: 'name-only' }) });
  bad.context.hcEngine.list = async () => [claudeRecord({ pendingSpawnedAt: '5' })];
  bad.context.hcEngine.adopt = async () => ({
    relabel: () => {
      throw new Error('read only');
    },
  });
  bad.context.readHead = () => '';
  const s = build();
  s.context.hcEngine.list = async () => [claudeRecord({ pendingSpawnedAt: '5', pendingTag: 'tag9', forkFrom: 'parent' })];
  s.context.hcEngine.adopt = async () => null;
  await s.api.adoptHcSessions();
  assert.deepEqual({ ...s.context.activeSessions.get('sid1').pendingLaunch }, { tag: 'tag9', forkFrom: 'parent', projectPath: '/src/app', spawnedAt: 5 });

  bad.context.PROJECTS_DIR = os.tmpdir();
  bad.context.getCachedSession = () => ({ folder: 'name-only' });
  bad.context.readHead = () => '';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-hc-real-'));
  try {
    fs.mkdirSync(path.join(dir, '-src-app'));
    fs.writeFileSync(path.join(dir, '-src-app', 'sid1.jsonl'), '');
    bad.context.PROJECTS_DIR = dir;
    await bad.api.adoptHcSessions();
    assert.equal(bad.context.activeSessions.has('sid1'), true);
    assert.match(bad.calls.error[0], /could not clear the labels of sid1/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an OpenCode session gets its tools and code graph, a terminal its activity, and Windows no process poll', async () => {
  const { api, context, calls } = build({ process: { platform: 'win32' }, adoptMcpServer: (id, key, port) => ({ key, port }) });
  context.hcEngine.list = async () => [
    { address: 'o1', cwd: '/src/oc', labels: { sid: 'oc1', runtime: 'opencode', projectId: 'px', ide: '1', ideKey: 'k', idePort: '4000' } },
    { address: 't1', cwd: '/src/t', labels: { sid: 'term1', kind: 'terminal' } },
  ];
  await api.adoptHcSessions();
  assert.deepEqual(calls.graph, [{ id: 'oc1', graph: { url: 'http://graph' } }]);
  assert.deepEqual(context.activeSessions.get('oc1').mcpServer, { key: 'k', port: 4000 });
  assert.equal(context.activeSessions.get('oc1').ideLost, false);
  assert.deepEqual(calls.activity, [{ shellName: 'zsh', canPollProcess: false, pickedUp: true }]);
  assert.equal(context.activeSessions.get('term1').tools, null);
});

test('records that cannot be rebuilt are skipped or logged, one at a time', async () => {
  const { api, context, calls } = build();
  context.activeSessions.set('known', {});
  context.hcEngine.list = async () => [
    { address: 'n1', cwd: '/x' },
    { address: 'n2', cwd: '/x', labels: { app: 'axiboard' } },
    { address: 'n3', cwd: '/x', labels: { sid: 'known' } },
    { address: 'n4', cwd: '/x', labels: { sid: 'boom' } },
    { address: 'n5', cwd: '/x', labels: { sid: 'fine', runtime: 'codex' } },
  ];
  context.hcEngine.adopt = async (record) => {
    if (record.address === 'n4') throw new Error('adopt failed');
    return null;
  };
  await api.adoptHcSessions();
  assert.deepEqual([...context.activeSessions.keys()], ['known', 'fine']);
  assert.equal(calls.error.length, 1);
  assert.match(calls.error[0], /could not pick up boom/);
  assert.match(calls.info[0], /picked up fine \(cli\) running in n5/);

  const anon = build();
  anon.context.hcEngine.list = async () => [
    {
      cwd: '/x',
      get labels() {
        throw new Error('unreadable');
      },
    },
  ];
  await anon.api.adoptHcSessions();
  assert.match(anon.calls.error[0], /could not pick up a session/);
});
