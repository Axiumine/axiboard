// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// session-transitions.ts: the app claims a Claude session's id as soon as it knows it, with the real database.
const srcPaths = require('../testing/paths');
const { appFork, branchOf, forkOfBranched, startApp, DESKTOP, CHANGES_OF_ID } = require('./helpers/session-transitions-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// Real database: the source and its claimed fork each keep their own token and parent.
const electronBin = require('electron');

/** Run `body` with the app over the real database, under Electron, in a temporary data folder. */
function runOnRealDatabase(label, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-transitions-db-'));
  try {
    const r = spawnSync(
      electronBin,
      [
        '-e',
        `
      const assert = require('node:assert/strict');
      const db = require(${JSON.stringify(srcPaths.file('db'))});
      ${startApp}
      const launchOf = (id) => { const m = db.getMeta(id); return [m.launchedBy, m.squadId, m.squadName]; };
      (async () => {
        const app = startApp(process.cwd(), db);
        try {
          ${body}
        } finally { app.close(); db.closeDb(); }
      })().catch((err) => { console.error(err); process.exitCode = 1; });
    `,
      ],
      {
        cwd: DESKTOP,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: dir },
        encoding: 'utf8',
      },
    );
    assert.equal(r.status, 0, `${label}: ${r.stderr || r.stdout}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// G is live. Z was branched from G, and B is a fork of Z: the first user row of
// B's transcript still names G as its source.
for (const how of ['started', 'adopted']) {
  for (const order of [
    ['G', 'B'],
    ['B', 'G'],
  ]) {
    const startGAndB = async (app) => {
      if (how === 'adopted') {
        await app.adopt(...order.map((id) => ({ sid: id, runtime: 'claude', ...(id === 'B' && { forkFrom: 'Z' }) })));
      } else {
        for (const id of order) await (id === 'G' ? app.resume('G') : app.open('B', { forkFrom: 'Z' }));
      }
      assert.deepEqual([...app.activeSessions.keys()], order);
    };

    test(`a fork of a branched session that exits before its transcript is seen does not lose it to an older ancestor (${how}, ${order})`, async () => {
      const app = startApp(DESKTOP);
      try {
        await startGAndB(app);
        const g = app.activeSessions.get('G');
        app.write('B', ...forkOfBranched('B', 'G'));
        app.exit('B');
        assert.deepEqual([...app.activeSessions.keys()], ['G'], 'B has left the list before the first pass');
        for (const look of ['first', 'second']) {
          app.pass();
          assert.deepEqual(app.rekeyed, [], `${look} pass`);
          assert.deepEqual(app.changes, []);
          assert.equal(g.realSessionId, undefined);
          assert.deepEqual([...app.activeSessions], [['G', g]]);
          assert.ok(g.knownJsonlFiles.has('B.jsonl'), 'it counts as known');
        }
      } finally {
        app.close();
      }
    });

    test(`a fork of a branched session that is first seen with its own /branch changes to it, and an older ancestor takes nothing (${how}, ${order})`, async () => {
      const app = startApp(DESKTOP);
      try {
        await startGAndB(app);
        const g = app.activeSessions.get('G');
        const b = app.activeSessions.get('B');
        app.write('B', ...forkOfBranched('B', 'G'));
        app.write('C', ...branchOf('C', 'B'));
        for (const look of ['first', 'second']) {
          app.pass();
          assert.deepEqual(app.rekeyed, [['B', 'C']], `${look} pass`);
          assert.deepEqual(app.changes, [['session-forked', 'B', 'C']]);
          assert.equal(b.realSessionId, 'C');
          assert.equal(g.realSessionId, undefined);
          assert.deepEqual([...app.activeSessions.keys()].sort(), ['C', 'G']);
          assert.equal(app.activeSessions.get('C'), b);
          assert.equal(app.activeSessions.get('G'), g);
          for (const s of [g, b]) assert.deepEqual([...s.knownJsonlFiles].sort(), ['B.jsonl', 'C.jsonl']);
        }
      } finally {
        app.close();
      }
    });
  }
}

for (const then of ['exits', 'branches']) {
  test(`with the real database, a fork of a branched session that ${then} before the first pass and its older ancestor keep their own launch data`, () => {
    for (const order of [
      ['G', 'B'],
      ['B', 'G'],
    ]) {
      runOnRealDatabase(
        String(order),
        `
        const rows = ${JSON.stringify({ B: forkOfBranched('B', 'G'), C: branchOf('C', 'B') })};
        const launches = {
          G: { launch: { launchedBy: 'g-parent', squadId: 'sq-g', squadName: 'claude-1' } },
          B: { forkFrom: 'Z', launch: { launchedBy: 'b-parent', squadId: 'sq-b', squadName: 'claude-2' } },
        };
        for (const id of ${JSON.stringify(order)}) {
          assert.equal((await app.open(id, launches[id])).ok, true);
          db.setControlTokenHash(id, 'hash-' + id);
          db.setSessionLaunch('child-of-' + id, { launchedBy: id });
        }
        app.write('B', ...rows.B);
        if (${JSON.stringify(then)} === 'exits') app.exit('B'); else app.write('C', ...rows.C);
        app.pass();
        const fork = ${JSON.stringify(then)} === 'exits' ? 'B' : 'C';
        assert.equal(db.sessionIdForTokenHash('hash-G'), 'G');
        assert.equal(db.sessionIdForTokenHash('hash-B'), fork);
        assert.deepEqual(launchOf('G'), ['g-parent', 'sq-g', 'claude-1']);
        assert.deepEqual(launchOf(fork), ['b-parent', 'sq-b', 'claude-2']);
        assert.deepEqual(db.squadMembers('sq-g').map(m => m.sessionId), ['G']);
        assert.deepEqual(db.squadMembers('sq-b').map(m => m.sessionId), [fork]);
        assert.equal(db.getMeta('child-of-G').launchedBy, 'G');
        assert.equal(db.getMeta('child-of-B').launchedBy, fork);
      `,
      );
    }
  });
}

// The sessions herdr-core kept running are adopted one at a time, and the folder
// is already watched: a pass can run while a session waits for its turn. Here B
// is again a fork of a session branched from G, with no transcript yet.
const KEPT = { G: { sid: 'G', runtime: 'claude' }, B: { sid: 'B', runtime: 'claude', forkFrom: 'Z' } };

for (const order of [
  ['G', 'B'],
  ['B', 'G'],
]) {
  test(`a kept fork of a branched session that writes its transcript while it waits to be adopted keeps it (${order})`, async () => {
    const app = startApp(DESKTOP);
    try {
      let live = null; // the sessions already adopted while B waits
      await app.adoptRecords(
        order.map((id) => app.record(KEPT[id])),
        {
          B: () => {
            live = [...app.activeSessions];
            app.write('B', ...forkOfBranched('B', 'G'));
            app.pass();
          },
        },
      );
      assert.deepEqual(
        live.map(([id]) => id),
        order[0] === 'G' ? ['G'] : [],
      );
      assert.deepEqual(app.rekeyed, [], 'nothing moved while B waited');
      for (const look of ['first', 'second']) {
        app.pass();
        assert.deepEqual(app.rekeyed, [], `${look} pass after the adoptions`);
        assert.deepEqual(app.changes, []);
        assert.deepEqual([...app.activeSessions.keys()], order);
        for (const [id, session] of live) assert.equal(app.activeSessions.get(id), session, `${id} keeps its place`);
        assert.equal(app.activeSessions.get('G').forkFrom, null);
        assert.equal(app.activeSessions.get('B').forkFrom, 'Z');
        for (const s of app.activeSessions.values()) assert.equal(s.realSessionId, undefined);
      }
    } finally {
      app.close();
    }
  });

  test(`with the real database, a kept fork that writes its transcript while it waits to be adopted and its older ancestor keep their own launch data (${order})`, () => {
    runOnRealDatabase(
      String(order),
      `
      const kept = ${JSON.stringify(KEPT)};
      const launches = {
        G: { launchedBy: 'g-parent', squadId: 'sq-g', squadName: 'claude-1' },
        B: { launchedBy: 'b-parent', squadId: 'sq-b', squadName: 'claude-2' },
      };
      for (const id of ['G', 'B']) {
        db.setSessionLaunch(id, launches[id]);
        db.setControlTokenHash(id, 'hash-' + id);
        db.setSessionLaunch('child-of-' + id, { launchedBy: id });
      }
      await app.adoptRecords(${JSON.stringify(order)}.map(id => app.record(kept[id])), {
        B: () => { app.write('B', ...${JSON.stringify(forkOfBranched('B', 'G'))}); app.pass(); },
      });
      app.pass();
      assert.deepEqual(app.rekeyed, []);
      assert.deepEqual([...app.activeSessions.keys()], ${JSON.stringify(order)});
      for (const id of ['G', 'B']) {
        assert.equal(db.sessionIdForTokenHash('hash-' + id), id);
        assert.deepEqual(launchOf(id), Object.values(launches[id]));
        assert.deepEqual(db.squadMembers(launches[id].squadId).map(m => m.sessionId), [id]);
        assert.equal(db.getMeta('child-of-' + id).launchedBy, id);
      }
    `,
    );
  });

  test(`a kept fork of a branched session that could not be adopted, and is still running, keeps its transcript (${order})`, async () => {
    const app = startApp(DESKTOP);
    try {
      const errors = app.collectErrors();
      await app.adoptRecords(
        order.map((id) => app.record(KEPT[id])),
        {
          B: () => {
            throw new Error('hc is gone');
          },
        },
      );
      assert.equal(errors.length, 1);
      const g = app.activeSessions.get('G');
      assert.deepEqual([...app.activeSessions], [['G', g]]);
      app.write('B', ...forkOfBranched('B', 'G'));
      for (const look of ['first', 'second']) {
        app.pass();
        assert.deepEqual(app.rekeyed, [], `${look} pass`);
        assert.deepEqual(app.changes, []);
        assert.deepEqual([...app.activeSessions], [['G', g]]);
        assert.equal(g.realSessionId, undefined);
      }
      assert.equal(errors.length, 1);
    } finally {
      app.close();
    }
  });
}

test('every known Claude id is claimed before the first kept session is adopted, and no other', async () => {
  const app = startApp(DESKTOP);
  try {
    app.write('old-labels', ...appFork('old-labels')); // its labels say it waits, but its id is real
    const kept = [
      { sid: 'terminal', kind: 'terminal' },
      { sid: 'terminal-with-runtime', kind: 'terminal', runtime: 'claude' },
      { sid: 'claude', runtime: 'claude' },
      { sid: 'claude-fork', runtime: 'claude', forkFrom: 'Z' },
      { sid: 'default-runtime' },
      { sid: 'default-runtime-and-kind', kind: undefined },
      { sid: 'codex', runtime: 'codex' },
      { sid: 'ses_opencode', runtime: 'opencode' },
      { sid: 'waiting-fork', runtime: 'claude', forkFrom: 'Z', pendingSpawnedAt: '4000' },
      { sid: 'old-labels', runtime: 'claude', forkFrom: 'Z', pendingSpawnedAt: '4000' },
      { sid: 'codex-waiting', runtime: 'codex', pendingTag: 'axiboard_waiting', pendingSpawnedAt: '4000' },
      { sid: 'opencode-waiting', runtime: 'opencode', pendingTag: 'ses_waiting', pendingSpawnedAt: '4000' },
    ];
    const ids = [...kept.map((labels) => labels.sid), 'axiboard_waiting', 'ses_waiting', undefined, ''];
    let before = null;
    // Two records have no sid, and one has no labels.
    await app.adoptRecords([...kept, { runtime: 'claude' }, { sid: '', runtime: 'claude' }].map(app.record).concat({ cwd: app.projectPath }), {
      terminal: () => {
        before = ids.filter(app.claimed);
      },
    });
    const known = ['claude', 'claude-fork', 'default-runtime', 'default-runtime-and-kind'];
    assert.deepEqual(before, known);
    assert.deepEqual(
      [...app.activeSessions.keys()],
      kept.map((labels) => labels.sid),
    );
    assert.deepEqual(ids.filter(app.claimed), [...known, 'old-labels'], 'its own adoption claims the one whose id is real');
  } finally {
    app.close();
  }
});

test('a kept record that cannot be read, or an adoption that fails, does not stop the others', async () => {
  const app = startApp(DESKTOP);
  try {
    const errors = app.collectErrors();
    const unreadable = {
      get labels() {
        throw new Error('unreadable');
      },
    };
    const ids = ['first', 'fails', 'last'];
    const [first, fails, last] = ids.map((sid) => app.record({ sid, runtime: 'claude' }));
    let before = null;
    await app.adoptRecords([null, first, unreadable, fails, last], {
      first: () => {
        before = ids.filter(app.claimed);
      },
      fails: () => {
        throw new Error('hc is gone');
      },
    });
    assert.deepEqual(before, ids, 'all claimed before the first adoption');
    assert.deepEqual([...app.activeSessions.keys()], ['first', 'last']);
    assert.equal(app.claimed('fails'), true, 'it is still running: its claim stays');
    assert.equal(errors.length, 3, 'each is logged once');
  } finally {
    app.close();
  }
});

test('the id of a Claude session is claimed when it starts fresh or is picked up from herdr-core, not when it is resumed', async () => {
  const app = startApp(DESKTOP);
  try {
    await app.open('new');
    await app.open('fork', { forkFrom: 'Z' });
    await app.resume('resumed');
    await app.open('never-wrote', {}, false); // no cached row: it starts again as a new session
    // The last one's labels still say it waits, as older builds left them, but its transcript is there.
    app.write('kept-old-labels', ...appFork('kept-old-labels'));
    await app.adopt({ sid: 'kept', runtime: 'claude' }, { sid: 'kept-fork', runtime: 'claude', forkFrom: 'Z' }, { sid: 'kept-old-labels', runtime: 'claude', forkFrom: 'Z', pendingSpawnedAt: '4000' });
    const ids = ['new', 'fork', 'resumed', 'never-wrote', 'kept', 'kept-fork', 'kept-old-labels'];
    assert.deepEqual([...app.activeSessions.keys()], ids);
    assert.deepEqual(
      ids.filter((id) => !app.claimed(id)),
      ['resumed'],
    );
    // An id claimed when its session started stays claimed once the session is resumed.
    app.exit('new');
    assert.equal(app.claimed('new'), true);
    assert.equal((await app.resume('new')).reattached, false);
    assert.equal(app.claimed('new'), true);
  } finally {
    app.close();
  }
});

test('no id is claimed for a terminal, a waiting fork from an older build, or a Codex or OpenCode session', async () => {
  const app = startApp(DESKTOP);
  try {
    await app.open('terminal', { type: 'terminal' });
    for (const runtime of ['codex', 'opencode']) {
      await app.open(`${runtime}-new`, { runtime });
      await app.resume(`${runtime}-resumed`, runtime);
    }
    await app.open('codex-fork', { runtime: 'codex', forkFrom: 'Z' });
    assert.equal((await app.open('opencode-fork', { runtime: 'opencode', forkFrom: 'Z' })).ok, false, 'OpenCode cannot fork');
    await app.adopt(
      { sid: 'terminal-kept', kind: 'terminal' },
      { sid: 'waiting-fork', runtime: 'claude', forkFrom: 'Z', pendingSpawnedAt: '4000' },
      { sid: 'codex-kept', runtime: 'codex' },
      { sid: 'codex-kept-waiting', runtime: 'codex', pendingTag: 'axiboard_kept', pendingSpawnedAt: '4000' },
      { sid: 'ses_kept', runtime: 'opencode' },
      { sid: 'opencode-kept-waiting', runtime: 'opencode', pendingTag: 'ses_waiting', pendingSpawnedAt: '4000' },
    );
    const ids = [...app.activeSessions.keys()];
    assert.deepEqual(ids, ['terminal', 'codex-new', 'codex-resumed', 'opencode-new', 'opencode-resumed', 'codex-fork', 'terminal-kept', 'waiting-fork', 'codex-kept', 'codex-kept-waiting', 'ses_kept', 'opencode-kept-waiting']);
    // Nor the id a waiting session was started on (OpenCode), or its tag (Codex).
    const tags = [...app.activeSessions.values()].map((s) => s.pendingLaunch?.tag).filter(Boolean);
    assert.equal(tags.length, 5);
    assert.deepEqual([...ids, 'opencode-fork', ...tags].filter(app.claimed), []);
  } finally {
    app.close();
  }
});

test('Codex and OpenCode sessions still get their id from resolvePendingLaunches', async () => {
  const app = startApp(DESKTOP);
  try {
    // Codex: the id is in the name of the rollout, which carries the tag of the launch, or the source of a fork.
    const rollout = (id, meta) => app.write(`rollout-2026-08-26T11-55-02-${id}`, { type: 'session_meta', payload: { cwd: app.projectPath, timestamp: new Date().toISOString(), ...meta } });
    const [NEW_ID, FORK_ID] = ['01a03f6c-fdf9-7c83-86e3-c388f81d7651', '01a03f6c-fdf9-7c83-86e3-c388f81d7652'];
    await app.open('temp-codex', { runtime: 'codex' });
    await app.open('temp-codex-fork', { runtime: 'codex', forkFrom: 'codex-source' });
    const codex = app.activeSessions.get('temp-codex');
    const codexFork = app.activeSessions.get('temp-codex-fork');
    app.context.resolvePendingLaunches([rollout(NEW_ID, { originator: codex.pendingLaunch.tag }), rollout(FORK_ID, { forked_from_id: 'codex-source' })]);
    assert.equal(app.activeSessions.get(NEW_ID), codex);
    assert.equal(app.activeSessions.get(FORK_ID), codexFork);

    // OpenCode: the id was chosen at launch, and the session gets it once OpenCode has recorded it.
    await app.open('temp-opencode', { runtime: 'opencode' });
    await app.adopt({ sid: 'temp-kept', runtime: 'opencode', pendingTag: 'ses_kept', pendingSpawnedAt: '4000' });
    const opencode = app.activeSessions.get('temp-opencode');
    const kept = app.activeSessions.get('temp-kept');
    const chosen = opencode.pendingLaunch.tag;
    assert.match(chosen, /^ses_/);
    const harness = app.context.getHarness('opencode');
    const look = () => app.context.resolvePendingLaunches(app.context.pendingLaunchTags(harness), 'opencode');
    look();
    assert.equal(app.activeSessions.get('temp-opencode'), opencode, 'not recorded yet');
    app.openCodeRows.add(chosen).add('ses_kept');
    look();
    assert.equal(app.activeSessions.get(chosen), opencode);
    assert.equal(app.activeSessions.get('ses_kept'), kept);

    const moved = [
      ['temp-codex', NEW_ID],
      ['temp-codex-fork', FORK_ID],
      ['temp-opencode', chosen],
      ['temp-kept', 'ses_kept'],
    ];
    assert.deepEqual(app.rekeyed, moved);
    assert.deepEqual(
      app.changes,
      moved.map((ids) => ['session-detected', ...ids]),
    );
  } finally {
    app.close();
  }
});

// Someone opens S's new transcript as a session of its own and closes it
// before the first pass. S is still running on it, and must change to it.
for (const [what, start, files] of [...Object.entries(CHANGES_OF_ID).map(([change, rows]) => [change, "app.open('S')", rows]), ['a waiting fork from an older build', "app.adopt({ sid: 'S', runtime: 'claude', forkFrom: 'A', pendingSpawnedAt: '4000' })", { N: appFork('N') }]]) {
  test(`a new transcript that was resumed and closed before the first pass still goes to the session that made it, with its launch data: ${what}`, () => {
    runOnRealDatabase(
      what,
      `
      const files = ${JSON.stringify(files)};
      await ${start};
      const session = app.activeSessions.get('S');
      db.setSessionLaunch('S', { launchedBy: 'parent', squadId: 'sq', squadName: 'claude-1' });
      db.setControlTokenHash('S', 'hash-S');
      db.setSessionLaunch('child', { launchedBy: 'S' });
      for (const [id, rows] of Object.entries(files)) app.write(id, ...rows);
      assert.equal((await app.resume('N')).ok, true);
      assert.notEqual(app.activeSessions.get('N'), session, 'N is a session of its own');
      app.exit('N');
      assert.deepEqual([...app.activeSessions], [['S', session]], 'N has left the list before the first pass');
      for (const look of ['first', 'second']) {
        app.pass();
        assert.deepEqual(app.rekeyed, [['S', 'N']], look + ' pass');
        assert.deepEqual(app.changes, [['session-forked', 'S', 'N']]);
        assert.equal(session.realSessionId, 'N');
        assert.deepEqual([...app.activeSessions], [['N', session]]);
        assert.ok(session.knownJsonlFiles.has('N.jsonl'));
      }
      assert.equal(db.sessionIdForTokenHash('hash-S'), 'N');
      assert.deepEqual(launchOf('N'), ['parent', 'sq', 'claude-1']);
      assert.deepEqual(db.squadMembers('sq').map(m => m.sessionId), ['N']);
      assert.equal(db.getMeta('child').launchedBy, 'N');
    `,
    );
  });
}
