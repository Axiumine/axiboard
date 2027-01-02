// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Link: the remote API called in this process, its events, and the computer's own methods.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BrowserWindow } from '../../src/electron/window.ts';
import { createGitRuns } from '../../src/engine/git-running.ts';
import { createLink } from '../../src/engine/link.ts';

function setup({ results = {}, handlers = {}, synchronous = [], buffered, runs, stopUpdate } = {}) {
  const seen = { calls: [], closed: [], errors: [], sinks: new Set(), chosen: [] };
  const parts = {
    api: {
      call: async (method, params, client) => {
        seen.calls.push([method, params]);
        seen.client = client;
        return results[method] ?? { result: null };
      },
      capabilities: () => ['get-projects'],
      forwardsEvent: (channel) => channel !== 'hidden' && channel !== 'status-update',
    },
    addSink: (sink) => {
      seen.sinks.add(sink);
      return () => seen.sinks.delete(sink);
    },
    getHandler: (channel) => (handlers[channel] ? { kind: synchronous.includes(channel) ? 'on' : 'handle', fn: handlers[channel] } : null),
    forPhones: (_channel, args) => args.filter((arg) => arg !== 'private'),
    onClientClosed: (client) => seen.closed.push(client),
    desktopName: 'box',
    log: { error: (...data) => seen.errors.push(data) },
    choosing: (file, run) => {
      seen.chosen.push(file);
      return run();
    },
    ...(buffered ? { buffered } : {}),
    ...(runs ? { runs } : {}),
    ...(stopUpdate ? { stopUpdate } : {}),
    firstSteps: () => ({ show: () => 'all', end: () => seen.closed.push('first steps') }),
    startOtherCli: async (id, place) => ({ sessionId: `${id} in ${place.projectPath}` }),
    bypassNotice: () => ({ isDue: () => true, keep: () => seen.closed.push('bypass kept') }),
  };
  const { link, raw, close } = createLink(parts);
  const events = [];
  const stop = link.onEvent((event) => events.push(event));
  const emit = (channel, ...args) => {
    for (const sink of seen.sinks) sink(channel, args);
  };
  return { link, raw, close, seen, events, emit, stop };
}

test('a call goes as over the wire, and an error of the engine rejects', async () => {
  const kept = { name: 'kept', at: new Date(0), none: undefined };
  const { link, seen } = setup({ results: { 'get-projects': { result: [kept] }, 'stop-session': { error: 'No such session' }, 'toggle-star': { result: undefined } } });
  const [copy] = await link.request('get-projects', true);
  assert.deepEqual(copy, { name: 'kept', at: '1970-01-01T00:00:00.000Z' });
  assert.notEqual(copy, kept);
  assert.deepEqual(seen.calls[0], ['get-projects', [true]]);
  assert.equal(await link.request('toggle-star', 'a'), undefined);
  await assert.rejects(link.request('stop-session', 'a'), /^Error: No such session$/);
  assert.equal(link.has('get-projects'), true);
  assert.equal(link.has('launch-session'), false);
  // The computer, as notifications and sent files know it, with no network to gather output for.
  assert.deepEqual([seen.client.device.id, seen.client.device.name, seen.client.batchMs, seen.client.bufferedAmount()], ['desktop', 'box', 5, 0]);
});

test('the events a phone gets, and the terminals that are attached', async () => {
  const { link, events, emit, seen, stop } = setup();
  emit('cli-busy-state', 'a', true, 'private');
  emit('hidden', 'x');
  await link.request('attach-terminal', 'a');
  seen.client.send({ event: 'terminal-data', args: ['a', 'out', 3] });
  seen.client.send({ event: '', args: [] });
  assert.deepEqual(events, [
    { event: 'cli-busy-state', args: ['a', true] },
    { event: 'terminal-data', args: ['a', 'out', 3] },
  ]);
  stop();
  emit('cli-busy-state', 'a', false);
  assert.equal(events.length, 2);
});

test('the access of the phones comes as it changes, to the interface alone', () => {
  const { events, emit } = setup();
  emit('remote-access-status', { enabled: true, running: true, clients: [], paired: 1 });
  assert.deepEqual(events, [{ event: 'remote-access-status', args: [{ enabled: true, running: true, clients: [], paired: 1 }] }]);
});

test('what the app says it does comes though no phone hears it', () => {
  const { events, emit } = setup();
  emit('status-update', 'Indexing sessions', 'info');
  assert.deepEqual(events, [{ event: 'status-update', args: ['Indexing sessions', 'info'] }]);
});

test('what only the computer hears of agents comes too, from the engine and from the window’s page', () => {
  const window = new BrowserWindow();
  const { link, events, emit, close } = setup();
  assert.ok(link);
  emit('mcp-open-file', 's', { filePath: '/w/a.ts' });
  emit('open-in-app', { kind: 'session', sessionId: 's' });
  window.webContents.send('place-folder-asked', 1);
  // The page gets every event too: only what is sent to it alone is taken from there.
  window.webContents.send('mcp-open-file', 's', {});
  assert.deepEqual(
    events.map((event) => event.event),
    ['mcp-open-file', 'open-in-app', 'place-folder-asked'],
  );
  close();
  window.webContents.send('place-folder-asked', 2);
  assert.equal(events.length, 3);
  window.destroy();
});

test('a listener that throws does not stop the others', () => {
  const { link, events, emit, seen } = setup();
  link.onEvent(() => {
    throw new Error('broken view');
  });
  const after = [];
  link.onEvent((event) => after.push(event.event));
  emit('harnesses-changed');
  assert.equal(events.length, 1);
  assert.deepEqual(after, ['harnesses-changed']);
  assert.match(seen.errors[0][0], /harnesses-changed/);
});

test("'projects-changed' comes at most once a second, with the wider reason", (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 10_000 });
  const { events, emit, close } = setup();
  emit('projects-changed', 'sessions');
  emit('projects-changed', 'sessions');
  emit('projects-changed', 'project');
  emit('projects-changed', 'sessions');
  assert.deepEqual(
    events.map((e) => e.args),
    [['sessions']],
  );
  t.mock.timers.tick(1000);
  assert.deepEqual(
    events.map((e) => e.args),
    [['sessions'], ['project']],
  );
  emit('projects-changed', 'sessions');
  close();
  t.mock.timers.tick(5000);
  assert.equal(events.length, 2);
});

test('closing lets go of the client and of the engine', () => {
  const { close, seen } = setup();
  close();
  assert.equal(seen.sinks.size, 0);
  assert.equal(seen.closed[0].device.id, 'desktop');
});

test("the computer's own methods are a closed list, called with no window", async () => {
  const asked = [];
  const note =
    (name) =>
    (event, ...params) => {
      asked.push([name, event, params]);
      return { name };
    };
  const { link, seen } = setup({ handlers: { 'remote-access-set-port': note('port'), 'export-installers': note('export'), 'stop-session': note('stop') } });
  assert.deepEqual(await link.computer('remote-access-set-port', 4000), { name: 'port' });
  assert.deepEqual(await link.computer('export-installers', '/out.json'), { name: 'export' });
  assert.deepEqual(asked, [
    ['port', {}, [4000]],
    ['export', {}, []],
  ]);
  assert.deepEqual(seen.chosen, ['/out.json']);
  await assert.rejects(link.computer('export-installers', ''), /needs a file/);
  await assert.rejects(link.computer('import-installers'), /Not available on this computer/);
  await assert.rejects(link.computer('stop-session', 'a'), /Not available on this computer/);
});

test('a synchronous channel of the window answers through the event of the call', async () => {
  const handlers = {
    'remote-access-status': (event, name) => {
      event.returnValue = { kept: name };
    },
    'remote-access-cancel-pairing': () => undefined,
  };
  const { link } = setup({ handlers, synchronous: ['remote-access-status', 'remote-access-cancel-pairing'] });
  assert.deepEqual(await link.computer('remote-access-status', 'draft'), { kept: 'draft' });
  // A message that nothing answers: what JSON cannot say is gone.
  assert.equal(await link.computer('remote-access-cancel-pairing'), undefined);
});

test('a session that died hands over its output before its end is told, and a file written to is told', () => {
  const { events, emit } = setup();
  emit('terminal-data', 's', 'last words');
  emit('process-exited', 's', 1, undefined, false);
  emit('file-changed', '/w/a.ts');
  const heard = events.filter((event) => event.event !== 'terminal-data');
  assert.deepEqual(
    heard.map((event) => event.event),
    ['session-last-output', 'process-exited', 'file-changed'],
  );
  assert.equal(heard[0].args[0], 's');
  assert.match(heard[0].args[1], /^last words[\s\S]*session exited \(code 1\)/);
});

test('a second window is not moved by open_in_axiboard, and says what waits to be read by it', async () => {
  const window = new BrowserWindow();
  const { events, emit, seen, link, raw } = setup({ buffered: () => 42, results: { 'attach-terminal': { result: null } } });
  emit('open-in-app', { kind: 'session', sessionId: 's' });
  window.webContents.send('place-folder-asked', 1);
  emit('mcp-open-file', 's', { filePath: '/w/a.ts' });
  assert.deepEqual(
    events.map((event) => event.event),
    ['mcp-open-file'],
  );
  await link.request('attach-terminal', 's');
  assert.equal(seen.client.bufferedAmount(), 42);
  assert.deepEqual(raw.methods(), ['get-projects']);
  window.destroy();
});

test('what a window runs on a repository is kept for every window, and the first one’s sink hears its lines', async () => {
  const runs = createGitRuns();
  let done;
  const first = setup({ runs, results: { 'commit-project-git-staged': new Promise((resolve) => (done = resolve)) } });
  const second = setup({ runs, buffered: () => 0 });
  const committing = first.link.request('commit-project-git-staged', 'p', '/work/app', 'message', 'main');
  // Both sinks get what the engine tells: one of them hears it for all.
  for (const each of [first, second]) each.emit('git-graph-action-progress', { folderPath: '/work/app', actionId: 'commitStaged', text: 'lint' });
  const run = { id: 'p', folder: '/work/app', actionId: 'commitStaged', lines: ['lint'] };
  assert.deepEqual(await first.link.gitRunning(), [run]);
  assert.deepEqual(await second.link.gitRunning(), [run]);
  assert.deepEqual(await second.raw.computer('server-git-running', []), [run]);
  second.close();
  done({ result: { ok: true } });
  await committing;
  assert.deepEqual(await first.link.gitRunning(), []);
  assert.deepEqual(first.events.filter((event) => event.event === 'git-running-changed').at(-1).args, [{ id: 'p', folder: '/work/app', actionId: 'commitStaged', error: '', mine: true }]);
  // A window that left is told no more.
  assert.equal(second.events.filter((event) => event.event === 'git-running-changed').length, 1);
  first.close();
  assert.equal(setup().link.gitRunning, undefined);
});

test('a download is given up from any window, by a call of the program’s own', async () => {
  let stopped = 0;
  const stopUpdate = () => {
    stopped += 1;
  };
  const first = setup({ stopUpdate, runs: createGitRuns() });
  const second = setup({ stopUpdate, buffered: () => 0 });
  await first.link.stopUpdate();
  await second.raw.computer('server-stop-update', []);
  assert.equal(stopped, 2);
  // Every other call goes on to the engine's handlers.
  await assert.rejects(second.raw.computer('answer-place-folder', [1]), /Not available on this computer/);
  assert.equal(setup().link.stopUpdate, undefined);
  first.close();
  second.close();
});

test('the first steps are asked and ended behind the handlers that take only a page', async () => {
  const { link, seen } = setup({ handlers: { 'get-first-steps': () => null } });
  assert.equal(await link.computer('get-first-steps'), 'all');
  await link.computer('end-first-steps');
  assert.deepEqual(seen.closed, ['first steps']);
});

test('the notice of the bypass is asked and answered behind its handlers likewise', async () => {
  const { link, seen } = setup({ handlers: { 'get-bypass-notice': () => false } });
  assert.equal(await link.computer('get-bypass-notice'), true);
  await link.computer('end-bypass-notice');
  assert.deepEqual(seen.closed, ['bypass kept']);
});

test("a CLI the user added is started by the engine's own start, not by the window's handler", async () => {
  const { link } = setup();
  assert.deepEqual(await link.computer('start-other-cli', 'mine', { projectPath: '/p' }), { sessionId: 'mine in /p' });
});
