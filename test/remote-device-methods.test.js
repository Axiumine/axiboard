// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small remote-*.ts modules that give a paired device what the window has: each checks the shape of what it is asked,
// and gives the window's own handler the rest. What a device may not choose (a program, a prompt, a path) is checked here.
const srcPaths = require('../testing/paths');
const { test, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

/** Stands in for a module of main that is read when a method is asked for. */
function standIn(name, exports) {
  const file = srcPaths.file(name);
  require.cache[file] = { id: file, filename: file, loaded: true, exports, children: [], paths: [] };
}

const knowledge = { path: '/opt/cbm', configured: null, set: [] };
standIn('src/main/knowledge.ts', {
  binary: () => ({ binary: { found: knowledge.path ? { path: knowledge.path } : null }, settings: { binaryPath: knowledge.configured } }),
  setGlobalSettings: (patch) => {
    knowledge.set.push(patch);
    return { ok: true };
  },
});
standIn('src/main/cbm-locator.ts', {
  readVersion: (file) => (file.endsWith('cbm') ? [1, 2, 0] : null),
  listCbm: () => [
    { path: '/opt/cbm', source: 'installed', version: '1.0.0', ok: true },
    { path: '/usr/bin/cbm', source: 'agents', version: '0.9.0', ok: false },
  ],
});
standIn('src/main/project-schedules.ts', { schedulePausedReason: (row) => (row.enabled ? null : 'off') });

const terminals = [];
const ptyFile = require.resolve('node-pty');
require.cache[ptyFile] = {
  id: ptyFile,
  filename: ptyFile,
  loaded: true,
  children: [],
  paths: [],
  exports: {
    spawn(file, args, options) {
      const child = {
        file,
        args,
        options,
        written: [],
        sizes: [],
        killed: 0,
        onData(listener) {
          child.data = listener;
        },
        onExit(listener) {
          child.exit = listener;
        },
        write: (data) => {
          child.written.push(data);
        },
        resize: (cols, rows) => {
          child.sizes.push([cols, rows]);
        },
        kill: () => {
          child.killed += 1;
        },
      };
      terminals.push(child);
      return child;
    },
  },
};
process.env.AXIBOARD_GIT_MQ = process.execPath;

// The window's handlers, as main registers them.
const registry = require(srcPaths.file('src/main/ipc-registry.ts'));
const ipcMain = { handle() {}, on() {} };
registry.install(ipcMain);
const answers = {};
const heard = [];
for (const channel of ['get-merge-queue', 'list-env-files', 'list-schedules', 'get-open-questions', 'get-asked-permission', 'get-setting']) {
  ipcMain.handle(channel, (_event, ...args) => {
    heard.push([channel, ...args]);
    return answers[channel];
  });
}

const { createRemoteApi } = require(srcPaths.file('src/main/remote-api.ts'));
for (const name of ['remote-worktrees', 'remote-knowledge', 'remote-settings', 'remote-squad', 'remote-genui', 'remote-session-extras']) require(srcPaths.file(`src/main/${name}.ts`));
const { closeDeviceDashboards } = require(srcPaths.file('src/main/remote-merge-queue-dashboard.ts'));
const { offerContinuation } = require(srcPaths.file('src/main/remote-handoff.ts'));

const passed = [];
const api = createRemoteApi({
  getHandler: (channel) => ({
    fn: (_event, ...args) => {
      passed.push([channel, ...args]);
      return 'done';
    },
  }),
});
const ask = async (method, params = [], client = null) => (await api.call(method, params, client)).result;
const refused = async (method, params) => assert.match((await api.call(method, params, null)).error, /Wrong parameter/, `${method} ${JSON.stringify(params)}`);

beforeEach(() => {
  heard.length = 0;
  passed.length = 0;
  terminals.length = 0;
});

function device() {
  const sent = [];
  const one = {
    device: { id: 'phone' },
    waiting: 0,
    sent,
    send: (message) => {
      sent.push(message);
    },
    bufferedAmount: () => one.waiting,
  };
  return one;
}
const SIZE = { cols: 80, rows: 24 };

test('the dashboard of the merge queue: one for each device, for a project whose queue is on, ended with the device', async () => {
  const phone = device();
  for (const state of [undefined, { enabled: false, repository: '/code/a' }, { enabled: true }]) {
    answers['get-merge-queue'] = state;
    assert.deepEqual(await ask('open-merge-queue-dashboard', ['p1', SIZE], phone), { error: 'The merge queue of this project is not on.' });
  }
  answers['get-merge-queue'] = { enabled: true, repository: '/code/a' };
  // Nothing is open yet: what comes for a dashboard goes nowhere.
  await ask('merge-queue-dashboard-input', ['x', 'q'], phone);
  await ask('resize-merge-queue-dashboard', ['x', SIZE], phone);
  await ask('close-merge-queue-dashboard', ['x'], phone);
  closeDeviceDashboards(phone);

  const { id } = await ask('open-merge-queue-dashboard', ['p1', SIZE], phone);
  assert.deepEqual([terminals[0].args, terminals[0].options.cwd], [['ui'], '/code/a']);
  await ask('merge-queue-dashboard-input', [id, 'j'], phone);
  await ask('resize-merge-queue-dashboard', [id, { cols: 100, rows: 30 }], phone);
  assert.deepEqual([terminals[0].written, terminals[0].sizes], [['j'], [[100, 30]]]);
  terminals[0].data('row');
  assert.deepEqual(phone.sent, [{ event: 'merge-queue-dashboard-data', args: [id, 'row'] }]);

  // Another one takes its place.
  const second = await ask('open-merge-queue-dashboard', ['p1', SIZE], phone);
  assert.equal(terminals[0].killed, 1);
  // A device that does not keep up loses it, and is told.
  phone.waiting = 5 * 1024 * 1024;
  terminals[1].data('row');
  assert.deepEqual(phone.sent.at(-1), { event: 'merge-queue-dashboard-exit', args: [second.id] });
  assert.equal(terminals[1].killed, 1);

  phone.waiting = 0;
  const third = await ask('open-merge-queue-dashboard', ['p1', SIZE], phone);
  await ask('close-merge-queue-dashboard', [third.id], phone);
  assert.equal(terminals[2].killed, 1);
  await ask('open-merge-queue-dashboard', ['p1', SIZE], phone);
  closeDeviceDashboards(phone);
  assert.equal(terminals[3].killed, 1);
  await refused('open-merge-queue-dashboard', ['p1', { cols: 80 }]);
});

test('the page an interface is drawn in is the one of this build, or the device is told there is none', async () => {
  const read = mock.method(fs, 'readFileSync', (file) => {
    if (String(file).endsWith('genui-device.html')) return '<html>';
    throw new Error(String(file));
  });
  assert.deepEqual(await ask('get-gen-ui-page'), { html: '<html>' });
  read.mock.mockImplementation(() => {
    throw new Error('ENOENT');
  });
  assert.match((await ask('get-gen-ui-page')).error, /has no page for interfaces/);
  read.mock.restore();
});

test('a session goes on in another CLI: the computer writes the prompt, the device its instructions', async () => {
  const launched = [];
  let plan = { projectPath: '/code/a', projectId: 'p1', trackId: 't1', head: 'Read the old one.' };
  let written = { path: '/x/copy.md' };
  offerContinuation({
    plan: async () => plan,
    write: async () => written,
    launch: async (...args) => {
      launched.push(args);
      return { sessionId: 'new' };
    },
  });
  const planned = await ask('plan-continuation', ['s1']);
  assert.equal(planned.head, 'Read the old one.');
  assert.ok(planned.instructions.length > 0);

  const spec = { runtime: 'codex', options: { model: 'm', worktree: true, worktreeName: 'w' }, instructions: 'Finish it.' };
  assert.deepEqual(await ask('continue-session', ['s1', spec]), { sessionId: 'new' });
  const [[launch, trusted]] = launched;
  assert.deepEqual(trusted, { continueFrom: 's1', origin: 'phone' });
  assert.deepEqual([launch.projectId, launch.trackId, launch.options], ['p1', 't1', { model: 'm', worktree: false, worktreeName: '' }], 'never in a new worktree, whatever the agent it goes on with asks for');
  assert.ok(launch.initialPrompt.includes('Read the old one.') && launch.initialPrompt.includes('Finish it.'));

  plan = { projectPath: '/code/a', head: '' };
  await ask('continue-session', ['s1', spec]);
  assert.deepEqual(['projectId' in launched[1][0], 'trackId' in launched[1][0]], [false, false]);
  written = { error: 'No conversation' };
  assert.deepEqual(await ask('continue-session', ['s1', spec]), { error: 'No conversation' });
  plan = { error: 'No such session' };
  assert.deepEqual(await ask('continue-session', ['s1', spec]), { error: 'No such session' });
  assert.deepEqual(await ask('plan-continuation', ['s1']), { error: 'No such session' });
  await refused('continue-session', ['s1', { ...spec, runtime: 'terminal' }]);
});

test('a device chooses the code graph program among those found, and no other', async () => {
  const { programs } = await ask('list-knowledge-programs');
  assert.deepEqual(
    programs.map(({ path, inUse }) => [path, inUse]),
    [
      ['/opt/cbm', true],
      ['/usr/bin/cbm', false],
    ],
  );
  assert.deepEqual(await ask('use-knowledge-program', ['/tmp/evil']), { error: 'This is not one of the programs found on the computer' });
  assert.deepEqual(knowledge.set, []);
  await ask('use-knowledge-program', ['/usr/bin/cbm']);
  await ask('use-knowledge-program', ['']);
  assert.deepEqual(knowledge.set, [{ binaryPath: '/usr/bin/cbm' }, { binaryPath: '' }]);
  knowledge.path = null;
  assert.deepEqual(
    (await ask('list-knowledge-programs')).programs.map((program) => program.inUse),
    [false, false],
  );
});

test('a device names any program of the computer, which is kept once it says its version', async () => {
  knowledge.set.length = 0;
  assert.deepEqual(await ask('use-knowledge-program-file', ['/usr/bin/true']), { error: 'This file does not say a version of codebase-memory-mcp' });
  assert.deepEqual(knowledge.set, []);
  await ask('use-knowledge-program-file', ['/home/demo/cbm']);
  assert.deepEqual(knowledge.set, [{ binaryPath: '/home/demo/cbm' }]);
  await refused('use-knowledge-program-file', ['']);
});

test('the env files of a folder that is no project yet are named, not read', async () => {
  answers['list-env-files'] = ['.env'];
  assert.deepEqual(await ask('list-folder-env-files', ['/code/a']), ['.env']);
  assert.deepEqual(heard, [['list-env-files', '/code/a']]);
  await refused('get-folder-git-status', ['relative']);
});

test('the calendar of a month has the tasks that are on, of one project or of all, and counts the others', async () => {
  const task = (id, projectId, enabled = true) => ({ id, name: id, projectId, enabled, every: 'day', atHour: 9, atMinute: 0 });
  answers['list-schedules'] = [task('a', 'p1'), task('b', 'p2'), task('c', 'p1', false)];
  const next = new Date(new Date().getFullYear() + 1, 0, 1);
  const month = { year: next.getFullYear(), month: 0, firstDay: 1 };
  const names = (days) => [...new Set(days.flatMap((day) => day.runs.map((run) => run.name)))].sort();
  const all = await ask('get-schedule-calendar', [month]);
  assert.deepEqual([names(all.days), all.skipped], [['a', 'b'], 1]);
  assert.deepEqual(names((await ask('get-schedule-calendar', [{ ...month, projectId: 'p2' }])).days), ['b']);
  answers['list-schedules'] = null;
  assert.equal((await ask('get-schedule-calendar', [month])).skipped, 0);
  await refused('get-schedule-calendar', [{ year: 2026, month: 12, firstDay: 0 }]);
});

test('"Test check" goes to the window\'s own handler, with a condition of the known shape', async () => {
  assert.equal(await ask('test-schedule-check', [{ projectId: 'p1', condition: { command: 'npm test' } }]), 'done');
  await refused('test-schedule-check', [{ projectId: 'p1' }]);
  await refused('test-schedule-check', [{ condition: { command: 'x'.repeat(4001) } }]);
});

test("the questions that wait: the agent's words are left out where the user keeps them off the phones", async () => {
  answers['get-open-questions'] = [{ sessionId: 's1', text: 'Which key?' }];
  answers['get-setting'] = {};
  assert.equal((await ask('get-open-questions'))[0].text, 'Which key?');
  answers['get-setting'] = { agentTextPhone: false };
  const [held] = await ask('get-open-questions');
  assert.equal(held.sessionId, 's1');
  assert.ok(held.text && !held.text.includes('key'));
  answers['get-open-questions'] = undefined;
  assert.deepEqual(await ask('get-open-questions'), []);
});

test('what a session asks a permission for is told, but where the agents’ words stay on the computer', async () => {
  const call = { callId: 'c1', tool: 'Bash', text: 'npm test' };
  answers['get-setting'] = {};
  answers['get-asked-permission'] = call;
  assert.deepEqual(await ask('get-asked-permission', ['s1']), call);
  answers['get-setting'] = { agentTextPhone: false };
  assert.equal(await ask('get-asked-permission', ['s1']), null);
  answers['get-setting'] = {};
  answers['get-asked-permission'] = undefined;
  assert.equal(await ask('get-asked-permission', ['s1']), null);
  await refused('answer-permission', ['s1', 'c1', 'yes']);
});

test('a session is set aside until a date, or brought back', async () => {
  await ask('set-session-later', ['s1', { until: '2026-12-24T09:00:00Z', note: 'After the call' }]);
  await ask('set-session-later', ['s1', { until: '2026-12-24T09:00:00Z', note: '' }]);
  await ask('set-session-later', ['s1', null]);
  assert.deepEqual(
    passed.map(([channel]) => channel),
    ['set-session-later', 'set-session-later', 'set-session-later'],
  );
  await refused('set-session-later', ['s1', { note: 'no date' }]);
});

test('a squad starts from a preset, with a known CLI for each member', async () => {
  const { presets, clis } = await ask('get-squad-presets');
  assert.ok(Object.keys(presets).length > 0);
  assert.ok(clis.includes('claude'));
  const request = { projectId: 'p1', presetId: Object.keys(presets)[0], goal: 'Ship it', clis: { dev: 'codex' } };
  assert.equal(await ask('start-squad', [request]), 'done');
  await refused('start-squad', [{ ...request, clis: ['codex'] }]);
  await refused('start-squad', [{ ...request, clis: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`m${i}`, 'claude'])) }]);
});

test("a folder's settings go by the folder's own key, never by another one", async () => {
  assert.equal(await ask('get-folder-settings', ['project:/code/a']), 'done');
  assert.equal(await ask('set-folder-settings', ['project:/code/a', { preLaunch: 'nvm use' }]), 'done');
  assert.deepEqual(
    passed.map(([channel, key]) => [channel, key]),
    [
      ['get-setting', 'project:/code/a'],
      ['patch-setting', 'project:/code/a'],
    ],
  );
  for (const key of ['global', 'project:', 'project:relative', 5]) await refused('get-folder-settings', [key]);
});

test("the messages of a squad are read as text, the newest of a long story, and its file's path stays here", async () => {
  const { offerSquadMessages } = require(srcPaths.file('src/main/remote-squad.ts'));
  offerSquadMessages((id) => (id === 's1' ? { file: '/data/squads/q/story.md' } : { error: 'This session is not in a squad.' }));
  const read = mock.method(fs, 'readFileSync', () => '# Squad messages\n\nNone yet.');
  assert.deepEqual(await ask('read-squad-messages', ['s1']), { text: '# Squad messages\n\nNone yet.' });
  assert.deepEqual(await ask('read-squad-messages', ['alone']), { error: 'This session is not in a squad.' });
  read.mock.mockImplementation(() => `old${'x'.repeat(500_000)}`);
  assert.equal((await ask('read-squad-messages', ['s1'])).text, `*The oldest messages are left out.*\n\n${'x'.repeat(500_000)}`);
  read.mock.restore();
  await refused('read-squad-messages', [7]);
});
