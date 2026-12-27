// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The signals the actions say by themselves (src/main/activity/signals.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { activityDb, at, by, call, commit, plain, result } = require('../testing/activity-rig');
const paths = require('../testing/paths');

const { createSignals } = require(paths.file('src/main/activity/signals'));
const { LARGE_OUTPUT, SIGNAL_KINDS } = require(paths.file('src/main/activity/signal-kinds'));

let n = 0;
/** `count` calls of one tool, each ending as `states` say (the last one repeats). */
function calls(count, tool, target, { states = ['ok'], day = 1, agent = null, step = 60 } = {}) {
  return Array.from({ length: count }, (_, i) => {
    const id = `x${++n}`;
    const minute = Math.floor((i * step) / 60);
    const time = at(day, 10, minute, (i * step) % 60);
    return [by(agent, call(id, time, tool, target)), result(id, time, states[Math.min(i, states.length - 1)])];
  }).flat();
}

/** Three failures, each tried again `gap` seconds later, an agent of its own. */
function retries(target, { gap = 60, agent = null } = {}) {
  const events = [];
  for (let i = 0; i < 3; i++) {
    const failed = `f${++n}`;
    const again = `g${++n}`;
    events.push(call(failed, at(1, 10, i * 20), 'Bash', target), result(failed, at(1, 10, i * 20), 'error'));
    events.push(by(agent, call(again, at(1, 10, i * 20, gap), 'Bash', target)), result(again, at(1, 10, i * 20, gap), 'ok'));
  }
  return events;
}

function setup(by = {}) {
  const { database, store } = activityDb();
  for (const [sessionId, events] of Object.entries(by)) commit(store, { sessionId }, events);
  return createSignals(database);
}

const kinds = (signals) => signals.map(({ kind, subject }) => `${kind}:${subject}`);
const all = ['s1', 's2', 's3', 's4'];

test('a command that comes back in three sessions is a signal; one that only looks, or only runs a script, is not', () => {
  const signals = setup({
    s1: [...calls(1, 'Bash', 'cd /x && make deploy'), ...calls(1, 'Bash', 'ls -la'), ...calls(1, 'Bash', 'git log --oneline'), ...calls(1, 'Bash', 'sed -n 1,5p a.txt')],
    s2: [...calls(1, 'Bash', 'make deploy 2>&1 | tail -3'), ...calls(1, 'Bash', 'ls -la'), ...calls(1, 'Bash', 'git log --oneline'), ...calls(1, 'Bash', 'sed -n 1,5p a.txt')],
    s3: [...calls(1, 'Bash', 'make deploy'), ...calls(1, 'Bash', 'ls -la'), ...calls(1, 'Bash', 'git log --oneline'), ...calls(1, 'Bash', 'sed -n 1,5p a.txt')],
    s4: [...calls(1, 'Bash', 'make other'), ...calls(2, 'PowerShell', 'make other')],
  })({ sessionIds: all });
  assert.deepEqual(kinds(signals), ['repeated-command:make deploy']);
  assert.equal(signals[0].count, 3);
  assert.equal(signals[0].sessions, 3);
  assert.equal(signals[0].errors, 0);
});

test('a command in only two sessions is not enough', () => {
  const signals = setup({ s1: calls(5, 'Bash', 'make deploy'), s2: calls(5, 'Bash', 'make deploy') })({ sessionIds: all });
  assert.deepEqual(signals, []);
});

test('scripts written in the command and thrown away are told by their runner', () => {
  const script = setup({
    s1: [...calls(1, 'Bash', 'python3 -c "print(1)"'), ...calls(1, 'Bash', 'python - <<EOF\nprint(2)\nEOF'), ...calls(2, 'Bash', 'node -e "1"'), ...calls(1, 'Bash', 'node --input-type=module -e x')],
    s2: [...calls(1, 'Bash', 'python -c "1"'), ...calls(1, 'Bash', 'python3 - <<EOF'), ...calls(1, 'Bash', 'ruby -e "1"'), ...calls(1, 'Bash', 'perl -e "1"'), ...calls(1, 'Bash', 'node - <<EOF')],
  })({ sessionIds: all });
  assert.deepEqual(kinds(script), ['throwaway-script:node', 'throwaway-script:python']);
  assert.equal(script[0].count, 4);
  assert.equal(script[1].count, 4);
});

test('a script is known with the options and the arguments round it, and a file that is run is not one', () => {
  const scripts = ["python3 -I - <<'E'\nprint(1)\nE", 'python3 - "$D" <<EOF\nprint(2)\nEOF', 'python3 -I -c "print(3)"', 'python -I - "$D" <<EOF\nEOF'];
  const files = ['python3 tools/plan.py -c plan.json', 'python3 -I tools/plan.py', 'node testing/run.mjs -e x'];
  const signals = setup(Object.fromEntries(['s1', 's2', 's3'].map((id) => [id, [...scripts, ...files].flatMap((command) => calls(1, 'Bash', command))])))({ sessionIds: all });
  assert.deepEqual(
    signals.filter(({ kind }) => kind === 'throwaway-script').map(({ subject, count }) => [subject, count]),
    [['python', 12]],
  );
  assert.deepEqual(
    signals
      .filter(({ kind }) => kind === 'repeated-command')
      .map(({ subject }) => subject)
      .sort(),
    [...files].sort(),
  );
});

test('a tool that fails one time in ten, in ten calls or more', () => {
  const signals = setup({
    s1: [...calls(10, 'WebFetch', 'https://example.com', { states: ['error', 'error', 'ok'] }), ...calls(10, 'Grep', 'x', { states: ['error', 'ok'] }), ...calls(10, 'Read', '/Users/demo/a.ts', { states: ['ok'], day: 2 }), ...calls(9, 'Glob', '*.ts', { states: ['error'] })],
  })({ sessionIds: all });
  const failing = signals.filter(({ kind }) => kind === 'failing-tool');
  assert.deepEqual(
    failing.map(({ subject, count, errors }) => [subject, count, errors]).sort(),
    [
      ['Grep', 10, 1],
      ['WebFetch', 10, 2],
    ].sort(),
  );
});

test('a failure tried again within ten minutes, three times, is a signal told by what was run', () => {
  const signals = setup({ s1: retries('cd /x && npm run build 2>&1 | tail -4') })({ sessionIds: all });
  assert.deepEqual(kinds(signals), ['retried:npm run build']);
  assert.equal(signals[0].count, 3);
  assert.equal(signals[0].errors, 3);
  assert.deepEqual(kinds(setup({ s1: retries('npm run build', { gap: 599 }) })({ sessionIds: all })), ['retried:npm run build']);
  assert.deepEqual(setup({ s1: retries('npm run build', { gap: 600 }) })({ sessionIds: all }), []);
});

test('a retry by another agent or of another thing is not one; a tool with no target is told by its name', () => {
  assert.deepEqual(setup({ s1: retries('npm run build', { agent: 'sub' }) })({ sessionIds: all }), []);
  const other = retries('npm run build').map((event) => (event.kind === 'call' && event.id.startsWith('g') ? { ...event, targets: ['npm run lint'] } : event));
  assert.deepEqual(setup({ s1: other })({ sessionIds: all }), []);
  const named = [];
  for (let i = 0; i < 3; i++) {
    named.push(call(`t${i}`, at(1, 10, i * 30), 'mcp__docs__search', ''), result(`t${i}`, at(1, 10, i * 30), 'error'));
    named.push(call(`u${i}`, at(1, 10, i * 30 + 1), 'mcp__docs__search', ''), result(`u${i}`, at(1, 10, i * 30 + 1), 'ok'));
  }
  assert.deepEqual(kinds(setup({ s1: named })({ sessionIds: all })), ['retried:mcp__docs__search']);
});

test('a file read ten times is a signal', () => {
  const signals = setup({ s1: calls(6, 'Read', '/Users/demo/CLAUDE.md'), s2: calls(4, 'Read', '/Users/demo/CLAUDE.md'), s3: [...calls(9, 'Read', '/Users/demo/other.ts'), ...calls(12, 'Read', '')] })({ sessionIds: all });
  assert.deepEqual(kinds(signals), ['reread-file:/Users/demo/CLAUDE.md']);
  assert.equal(signals[0].sessions, 2);
});

test('a tool that gave back a large answer three times is a signal, from the size on', () => {
  const answering = (chars) => calls(3, 'Bash', 'make log').map((event) => (event.kind === 'result' ? { ...event, outputChars: chars } : event));
  assert.deepEqual(kinds(setup({ s1: answering(LARGE_OUTPUT) })({ sessionIds: all })), ['large-output:make log']);
  assert.deepEqual(setup({ s1: answering(LARGE_OUTPUT - 1) })({ sessionIds: all }), []);
});

test('each signal says which actions it was seen in, the newest first and at most five', () => {
  const setupSignals = setup({ s1: calls(12, 'Read', '/Users/demo/a.ts') });
  const [signal] = setupSignals({ sessionIds: all });
  assert.equal(signal.count, 12);
  assert.equal(signal.actions.length, 5);
  assert.deepEqual(
    [...signal.actions].sort((a, b) => b - a),
    signal.actions,
  );
});

test('each kind tells three at most, the ones seen in more sessions first', () => {
  const events = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].flatMap((name) => calls(10, 'Read', `/Users/demo/${name}.ts`));
  const popular = calls(10, 'Read', '/Users/demo/z.ts');
  const signals = setup({ s1: [...events, ...popular], s2: calls(1, 'Read', '/Users/demo/z.ts') })({ sessionIds: all });
  assert.equal(signals.length, 3);
  assert.equal(signals[0].subject, '/Users/demo/z.ts');
  assert.deepEqual(
    signals.slice(1).map(({ subject }) => subject),
    ['/Users/demo/a.ts', '/Users/demo/b.ts'],
  );
});

test('only the sessions and the days asked for count', () => {
  const find = setup({ s1: calls(10, 'Read', '/Users/demo/a.ts'), s2: calls(10, 'Read', '/Users/demo/a.ts', { day: 20 }) });
  assert.equal(find({ sessionIds: ['s1', 's2'] })[0].count, 20);
  assert.deepEqual(
    plain(find({ sessionIds: ['s1'] })).map(({ count }) => count),
    [10],
  );
  assert.deepEqual(
    find({ sessionIds: ['s1', 's2'], since: at(10) }).map(({ count }) => count),
    [10],
  );
  assert.deepEqual(
    find({ sessionIds: ['s1', 's2'], until: at(10) }).map(({ count }) => count),
    [10],
  );
  assert.deepEqual(find({ sessionIds: [] }), []);
});

test('only the kinds asked for are looked for', () => {
  const find = setup({ s1: [...calls(10, 'Read', '/Users/demo/a.ts'), ...calls(3, 'Bash', 'python3 -c "1"')] });
  assert.deepEqual(kinds(find({ sessionIds: all })), ['throwaway-script:python', 'reread-file:/Users/demo/a.ts']);
  assert.deepEqual(kinds(find({ sessionIds: all }, ['reread-file'])), ['reread-file:/Users/demo/a.ts']);
  assert.deepEqual(find({ sessionIds: all }, []), []);
  assert.deepEqual(SIGNAL_KINDS, ['repeated-command', 'throwaway-script', 'large-output', 'retried', 'failing-tool', 'reread-file']);
});

// --- The actions a signal is made of ---

test('a search by a signal finds the actions it was counted from, and no other that has its words', () => {
  const { database, store, queries } = activityDb();
  const deploy = ['make deploy', 'cd /x && make deploy 2>&1 | tail -3', 'make deploy --all'];
  for (const sessionId of ['s1', 's2', 's3']) {
    commit(store, { sessionId }, [
      ...deploy.flatMap((command) => calls(1, 'Bash', command)),
      ...calls(4, 'Bash', 'node -e "1"'),
      ...calls(1, 'Bash', 'echo node'),
      ...calls(4, 'Read', '/Users/demo/a.ts'),
      ...calls(1, 'Read', '/Users/demo/a.tsx'),
      ...calls(1, 'Grep', '/Users/demo/a.ts'),
      ...calls(4, 'WebFetch', 'https://example.com', { states: ['error', 'ok'] }),
    ]);
  }
  commit(store, { sessionId: 's4' }, retries('make test'));
  const found = Object.fromEntries(createSignals(database)({ sessionIds: all }).map((signal) => [`${signal.kind}:${signal.subject}`, signal]));
  const search = (kind, subject, more = {}) => queries.search(all, { signal: { kind, subject }, limit: 100, ...more }).actions;
  for (const [name, { kind, subject, count, errors, actions }] of Object.entries(found)) {
    const shown = search(kind, subject);
    assert.equal(shown.length, kind === 'failing-tool' ? errors : count, name);
    if (kind !== 'failing-tool')
      assert.deepEqual(
        actions.filter((id) => !shown.some((action) => action.id === id)),
        [],
        name,
      );
  }
  assert.ok(found['repeated-command:make deploy'] && found['throwaway-script:node'] && found['reread-file:/Users/demo/a.ts'] && found['failing-tool:WebFetch'] && found['retried:make test']);
  assert.ok(search('failing-tool', 'WebFetch').every(({ state }) => state === 'error'));
  assert.equal(search('repeated-command', 'make deploy', { sessionId: 's1' }).length, found['repeated-command:make deploy'].count / 3);
  assert.deepEqual(search('repeated-command', 'nothing like it'), []);
});
