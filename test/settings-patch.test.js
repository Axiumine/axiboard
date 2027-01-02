// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one patch of the settings the main process runs (settings-patch.js):
// the checks of the shared model, the "one CLI stays on" rule, the side
// effects of a few settings and the event the other windows and phones follow.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSettingsPatcher, keepOneHarnessOn } = require(srcPaths.file('settings-patch'));

function setup(initial = { global: { sidebarWidth: 340 } }, over = {}) {
  const store = JSON.parse(JSON.stringify(initial));
  const writes = [];
  const events = [];
  const logged = [];
  const calls = { harnesses: 0, languageServers: [] };
  // Where the saved settings are read and written: inside the transaction, or not.
  const state = { inside: false, transactions: 0, outside: [] };
  const patcher = createSettingsPatcher({
    getSetting: (key) => {
      if (!state.inside) {
        state.outside.push(['read', key]);
      }
      return key in store ? JSON.parse(JSON.stringify(store[key])) : null;
    },
    setSetting: (key, value) => {
      if (!state.inside) {
        state.outside.push(['write', key]);
      }
      writes.push([key, value]);
      store[key] = JSON.parse(JSON.stringify(value));
    },
    withTransaction: (fn) => {
      state.transactions++;
      state.inside = true;
      try {
        return fn();
      } finally {
        state.inside = false;
      }
    },
    harnessIds: () => ['claude', 'codex'],
    launchableHarnessIds: () => ['claude', 'codex'],
    shellProfileIds: () => ['zsh'],
    onHarnessesChanged: () => {
      calls.harnesses++;
    },
    onLanguageServers: (on) => {
      calls.languageServers.push(on);
    },
    emit: (...args) => events.push(args),
    log: { error: (...args) => logged.push(args) },
    ...over,
  });
  return { patcher, store, writes, events, calls, logged, state };
}

test('a valid global patch is merged into the stored object and announced', async () => {
  const { patcher, store, events } = setup();
  const result = await patcher.patch('global', { visibleSessionCount: 8 });
  assert.deepEqual(result, { ok: true, settings: { sidebarWidth: 340, visibleSessionCount: 8 } });
  assert.deepEqual(store.global, { sidebarWidth: 340, visibleSessionCount: 8 });
  assert.deepEqual(events, [['global-settings-changed', { settings: { sidebarWidth: 340, visibleSessionCount: 8 }, changed: ['visibleSessionCount'] }]]);
});

test('the saved settings are read and written in one transaction, so a write another thread commits between the two is not lost', async () => {
  const { patcher, state } = setup();
  await patcher.patch('global', { visibleSessionCount: 8 });
  assert.equal(state.transactions, 1);
  assert.deepEqual(state.outside, [['read', 'global']], 'only the answer, read again after the side effects, is outside it');
});

test('an invalid patch writes nothing and announces nothing', async () => {
  const { patcher, writes, events } = setup();
  const result = await patcher.patch('global', { visibleSessionCount: 0 });
  assert.equal(result.ok, false);
  assert.equal(typeof result.error, 'string');
  assert.deepEqual(writes, []);
  assert.deepEqual(events, []);
});

test('the last CLI switched off stays on, and the change is reported once', async () => {
  const { patcher, store, calls } = setup();
  const result = await patcher.patch('global', { disabledHarnesses: ['claude', 'codex'] });
  assert.equal(result.ok, true);
  assert.deepEqual(store.global.disabledHarnesses, ['codex']);
  assert.deepEqual(result.settings.disabledHarnesses, ['codex']);
  assert.equal(calls.harnesses, 1);
});

test('a patch that leaves the set of CLIs as it was does not report a change', async () => {
  const { patcher, calls } = setup({ global: { disabledHarnesses: ['codex'] } });
  await patcher.patch('global', { disabledHarnesses: ['codex'] });
  await patcher.patch('global', { visibleSessionCount: 4 });
  assert.equal(calls.harnesses, 0);
});

test('keepOneHarnessOn keeps the one just switched off, else the first launchable', () => {
  const launchable = ['claude', 'codex', 'opencode'];
  assert.deepEqual(keepOneHarnessOn(['claude', 'codex', 'opencode'], new Set(['claude', 'opencode']), launchable), ['claude', 'opencode']);
  assert.deepEqual(keepOneHarnessOn(['claude', 'codex', 'opencode'], new Set(launchable), launchable), ['codex', 'opencode']);
  assert.deepEqual(keepOneHarnessOn(['claude'], new Set(), launchable), ['claude']);
  assert.deepEqual(keepOneHarnessOn(['claude'], new Set(), []), ['claude']);
});

test('languageServers calls the switch of the language servers', async () => {
  const { patcher, calls, store } = setup();
  const result = await patcher.patch('global', { languageServers: false });
  assert.equal(result.ok, true);
  assert.equal(store.global.languageServers, false);
  assert.deepEqual(calls.languageServers, [false]);
});

test('a side effect that fails leaves the value saved, announced and reported as saved', async () => {
  const { patcher, store, events, logged } = setup(undefined, {
    onHarnessesChanged: () => {
      throw new Error('ENOSPC: System limit for number of file watchers reached');
    },
  });
  const result = await patcher.patch('global', { disabledHarnesses: ['codex'] });
  assert.deepEqual(result, { ok: true, settings: { sidebarWidth: 340, disabledHarnesses: ['codex'] } });
  assert.deepEqual(store.global.disabledHarnesses, ['codex']);
  assert.deepEqual(events, [['global-settings-changed', { settings: { sidebarWidth: 340, disabledHarnesses: ['codex'] }, changed: ['disabledHarnesses'] }]]);
  assert.equal(logged.length, 1);
  assert.match(String(logged[0][1]?.message), /ENOSPC/);
});

test('a side effect that rejects does not stop the next one', async () => {
  const { patcher, store, events, logged, calls } = setup(undefined, {
    onHarnessesChanged: async () => {
      throw new Error('watch failed');
    },
    onLanguageServers: async () => {
      calls.languageServers.push('ran');
      throw new Error('stopAll rejected');
    },
  });
  const harnesses = await patcher.patch('global', { disabledHarnesses: ['claude'] });
  const servers = await patcher.patch('global', { languageServers: false });
  assert.equal(harnesses.ok, true);
  assert.equal(servers.ok, true);
  assert.equal(store.global.languageServers, false);
  assert.deepEqual(calls.languageServers, ['ran']);
  assert.equal(events.length, 2);
  assert.equal(logged.length, 2);
});

test('the settings announced and returned are the ones stored after the side effects', async () => {
  // Another patch saved while the language servers were stopping.
  const ctx = setup(undefined, {
    onLanguageServers: async () => {
      await Promise.resolve();
      ctx.store.global.visibleSessionCount = 7;
    },
  });
  const result = await ctx.patcher.patch('global', { languageServers: false });
  const expected = { sidebarWidth: 340, languageServers: false, visibleSessionCount: 7 };
  assert.deepEqual(result, { ok: true, settings: expected });
  assert.deepEqual(ctx.events, [['global-settings-changed', { settings: expected, changed: ['languageServers'] }]]);
});

test('a patch of editorPrefs with none stored yet, or stored as something else, becomes the editor preferences', async () => {
  const fresh = setup();
  assert.equal((await fresh.patcher.patch('global', { editorPrefs: { vim: true } })).ok, true);
  assert.deepEqual(fresh.store.global.editorPrefs, { vim: true });
  const odd = setup({ global: { editorPrefs: 'broken' } });
  assert.equal((await odd.patcher.patch('global', { editorPrefs: { minimap: false } })).ok, true);
  assert.deepEqual(odd.store.global.editorPrefs, { minimap: false });
});

test('a patch of editorPrefs is merged into the stored ones', async () => {
  const { patcher, store, events } = setup({ global: { editorPrefs: { minimap: false } } });
  const result = await patcher.patch('global', { editorPrefs: { vim: true } });
  assert.equal(result.ok, true);
  assert.deepEqual(store.global.editorPrefs, { minimap: false, vim: true });
  assert.deepEqual(events[0][1].changed, ['editorPrefs']);
});

test('a folder patch merges, null removes the key, and nothing is announced', async () => {
  const { patcher, store, events } = setup({ global: {}, 'project:/Users/demo/app': { chrome: true } });
  const key = 'project:/Users/demo/app';
  const set = await patcher.patch(key, { worktree: true });
  assert.deepEqual(set, { ok: true, settings: { chrome: true, worktree: true } });
  const cleared = await patcher.patch(key, { worktree: null });
  assert.equal(cleared.ok, true);
  assert.deepEqual(store[key], { chrome: true });
  assert.equal('worktree' in store[key], false);
  assert.deepEqual(events, []);
});

test('a folder patch only takes the fields a folder can override', async () => {
  const { patcher, writes } = setup();
  const result = await patcher.patch('project:/Users/demo/app', { visibleSessionCount: 3 });
  assert.equal(result.ok, false);
  assert.deepEqual(writes, []);
});

test('any other key is refused', async () => {
  const { patcher, writes } = setup();
  for (const key of ['windowBounds', 'project:', 'project:relative/path']) {
    const result = await patcher.patch(key, key === 'windowBounds' ? {} : { worktree: true });
    assert.equal(result.ok, false, key);
  }
  assert.deepEqual(writes, []);
});

test('a shell profile the computer does not have is refused', async () => {
  const { patcher } = setup();
  assert.equal((await patcher.patch('global', { shellProfile: 'zsh' })).ok, true);
  assert.equal((await patcher.patch('global', { shellProfile: 'fish' })).ok, false);
});

/** Shells that are listed when the test says so, as wsl.exe answers: `asked` counts how often they were asked for. */
function heldShells() {
  const held = { asked: 0 };
  const listed = new Promise((resolve) => {
    held.answer = () => resolve(['zsh']);
  });
  held.ids = () => {
    held.asked++;
    return listed;
  };
  return held;
}

test('a patch without a shell profile does not wait for the shells', async () => {
  const shells = heldShells();
  const { patcher, store } = setup({}, { shellProfileIds: shells.ids });
  assert.equal((await patcher.patch('global', { visibleSessionCount: 8 })).ok, true);
  assert.equal(store.global.visibleSessionCount, 8);
  assert.equal((await patcher.patch('global', 'not a patch')).ok, false);
  assert.equal(shells.asked, 0);
});

test('patches are saved in the order they came, also when only the first waits for the shells', async () => {
  const shells = heldShells();
  const { patcher, writes } = setup({}, { shellProfileIds: shells.ids });
  const first = patcher.patch('global', { shellProfile: 'zsh', visibleSessionCount: 3 });
  const second = patcher.patch('global', { visibleSessionCount: 8 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(writes, [], 'the second does not go before the one that waits');
  shells.answer();
  assert.equal((await first).ok, true);
  assert.equal((await second).ok, true);
  assert.deepEqual(
    writes.map(([, value]) => value.visibleSessionCount),
    [3, 8],
  );
});

test('a patch that fails does not hold the ones after it', async () => {
  const { patcher } = setup(
    {},
    {
      shellProfileIds: async () => {
        throw new Error('no shells');
      },
    },
  );
  const failed = patcher.patch('global', { shellProfile: 'zsh' });
  const next = patcher.patch('global', { visibleSessionCount: 8 });
  await assert.rejects(failed, /no shells/);
  assert.equal((await next).ok, true);
});

test('a Projects Folder that is not a full path on this computer is refused, and nothing is written', async () => {
  const { patcher, writes } = setup();
  // Full paths of Windows are relative ones elsewhere, and the other way round for none: ~user is expanded nowhere.
  const foreign = process.platform === 'win32' ? ['~someone'] : ['C:\\Code', 'D:/Code', '\\\\server\\share', '~someone'];
  for (const projectsRoot of foreign) {
    assert.deepEqual(await patcher.patch('global', { projectsRoot }), { ok: false, error: 'Projects Folder must be a full path on this computer, like ~/Code' }, projectsRoot);
  }
  assert.deepEqual(writes, []);
  for (const projectsRoot of ['', '~', '~/Code', require('node:path').resolve('/demo/Code')]) {
    assert.equal((await patcher.patch('global', { projectsRoot })).ok, true, projectsRoot);
  }
});

// --- Who does the work (shared/src/settings-work.ts) ---

test('another provider for a role takes its model and effort away, and the windows are told of all three', async () => {
  const { patcher, store, events } = setup({ global: { workSessionsProvider: 'codex', workSessionsModel: 'gpt-a', workSessionsEffort: 'high', workReasoningModel: 'qwen3.5:4b' } });
  const result = await patcher.patch('global', { workSessionsProvider: 'claude' });
  const settings = { workSessionsProvider: 'claude', workSessionsModel: '', workSessionsEffort: '', workReasoningModel: 'qwen3.5:4b' };
  assert.deepEqual(result, { ok: true, settings });
  assert.deepEqual(store.global, settings);
  assert.deepEqual(
    events.map(([channel, { changed }]) => [channel, [...changed].sort()]),
    [['global-settings-changed', ['workSessionsEffort', 'workSessionsModel', 'workSessionsProvider']]],
  );
});

test('a model or an effort that its provider cannot have is refused, against what is saved', async () => {
  const { patcher, writes, events, state } = setup({ global: { workSessionsProvider: 'opencode' } });
  assert.deepEqual(await patcher.patch('global', { workSessionsModel: 'sonnet' }), { ok: false, error: 'OpenCode names a model as provider/model.' });
  assert.deepEqual(await patcher.patch('global', { workReasoningEffort: 'high' }), { ok: false, error: 'The local model takes no effort.' });
  assert.deepEqual([writes, events], [[], []]);
  assert.deepEqual(state.outside, [], 'read in the transaction');
  assert.equal((await patcher.patch('global', { workSessionsModel: 'a/sonnet' })).ok, true);
});

test('nobody turns on what is not on this computer yet, and the answer says why; off is always taken', async () => {
  const { patcher, store, events } = setup({ global: {} }, { here: { platform: 'freebsd', execPath: 'axiboard' } });
  const refused = await patcher.patch('global', { axiboardUsesScreen: true, visibleSessionCount: 8 });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /only on a Mac and on Linux with X11/);
  assert.deepEqual([store.global, events], [{}, []]);
  assert.equal((await patcher.patch('global', { axiboardUsesScreen: false })).ok, true);
  const tried = setup({ global: {} }, { here: { platform: 'linux', execPath: 'axiboard' } });
  assert.equal((await tried.patcher.patch('global', { axiboardUsesScreen: true })).settings.axiboardUsesScreen, true);
});

test('the width of the sidebar goes beside what is saved by then, in one transaction, and is told to nobody', () => {
  const { patcher, store, events, state } = setup({ global: { permissionMode: 'auto', sidebarWidth: 340 } });
  store.global.permissionMode = 'bypassPermissions';
  assert.deepEqual(patcher.saveSidebarWidth(420), { ok: true });
  assert.deepEqual(store.global, { permissionMode: 'bypassPermissions', sidebarWidth: 420 });
  assert.deepEqual([state.transactions, state.outside, events], [1, [], []]);
  for (const wrong of [0, -5, 1.5, '420', null, undefined, { sidebarWidth: 1 }]) assert.deepEqual(patcher.saveSidebarWidth(wrong), { ok: false, error: 'Not a width' });
  assert.equal(store.global.sidebarWidth, 420);
  const empty = setup({});
  empty.patcher.saveSidebarWidth(300);
  assert.deepEqual(empty.store.global, { sidebarWidth: 300 }, 'the first setting that is saved');
});
