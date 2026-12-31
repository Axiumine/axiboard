// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of "Sessions started by sessions": their catalog entries
// (limits, defaults, words), the values the main process runs with (the real
// SETTING_DEFAULTS and resolveEffectiveSettings, a folder over the global
// one, saved by the real patcher) and the panel's controls on the global page
// and on a folder's page. The last two are the command guard's (R86): off by
// default, for the whole app.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const M = require(srcPaths.file('public/settings-model'));
const { resolveEffectiveSettings } = require(srcPaths.file('resolve-effective-settings'));
const { createSettingsPatcher } = require(srcPaths.file('settings-patch'));

const KEYS = ['agentSessions', 'agentSessionsMaxChildren', 'agentSessionsMaxDepth', 'agentSessionsMaxRunning'];
const LIMITS = {
  agentSessionsMaxChildren: { min: 1, max: 1000, default: 6, label: 'Most sessions one session can start' },
  agentSessionsMaxDepth: { min: 1, max: 1000, default: 2, label: 'Most levels of sessions started by sessions' },
  agentSessionsMaxRunning: { min: 1, max: 1000, default: 10, label: 'Most sessions started by sessions running at once' },
};
const SECTION = 'Sessions started by sessions';
const WORDS = {
  agentSessions: {
    label: 'Let sessions start other sessions',
    help: "Sessions get Axiboard's tools to start sessions in your projects, read them and message them.",
  },
  agentSessionsMaxChildren: { label: LIMITS.agentSessionsMaxChildren.label, help: 'Counts every session it has started, including those that have ended.' },
  agentSessionsMaxDepth: { label: LIMITS.agentSessionsMaxDepth.label, help: 'With 1, a session started by another session cannot start more.' },
  agentSessionsMaxRunning: { label: LIMITS.agentSessionsMaxRunning.label, help: 'Across all projects. Sessions you start yourself do not count.' },
};

// The command guard (agent-guard.js): its switch and its rules.
const GUARD_KEYS = ['agentSessionsGuard', 'agentSessionsForbid'];
const GUARD_WORDS = {
  agentSessionsGuard: {
    label: 'Hold dangerous commands in Claude sessions started by sessions',
    help: 'Checks the shell commands (Bash and PowerShell) of Claude sessions only. Codex and OpenCode sessions started by sessions are not checked.',
  },
  agentSessionsForbid: {
    label: 'Commands to hold (one regular expression per line; empty for the built-in list)',
    help: 'Start an exception with !, a comment with #.',
  },
};

// The usage of the account at which they start no more: off until the user sets it.
const QUOTA_KEY = 'agentSessionsQuotaPercent';

// What a session may read of others: its squad, unless the user lets it read more.
const READ_KEY = 'agentSessionsRead';
const READ_WORDS = {
  label: 'What sessions can read of other sessions',
  help: 'What was said in them, and what their agents tell you. A session always sees the names and the state of those of its project.',
};

const field = (key) => M.FIELDS.find((f) => f.key === key);

test('the catalog has the eight settings, in the CLIs & sessions tab and in this order, after Session Launch', () => {
  const agents = M.FIELDS.filter((f) => f.tab === 'agents');
  const all = [...KEYS, QUOTA_KEY, READ_KEY, ...GUARD_KEYS];
  assert.deepEqual(
    agents.slice(-8).map((f) => f.key),
    all,
  );
  assert.deepEqual(
    agents.slice(-8).map((f) => f.section),
    Array(8).fill(SECTION),
  );
  assert.deepEqual(
    M.FIELDS.filter((f) => all.includes(f.key)).map((f) => f.key),
    all,
  );
});

test('what sessions can read: the squad by default, and only the user widens it, for the whole app', () => {
  const { label, help, kind, default: byDefault, folder, choices } = field(READ_KEY);
  assert.deepEqual({ label, help }, READ_WORDS);
  assert.deepEqual([kind, byDefault, folder], ['choice', 'squad', false]);
  assert.deepEqual(choices, [
    { value: 'squad', label: 'Their squad' },
    { value: 'project', label: 'Their project' },
    { value: 'all', label: 'Every project' },
  ]);
  assert.equal(SETTING_DEFAULTS[READ_KEY], 'squad');
  for (const { value } of choices) assert.deepEqual(M.validateGlobalPatch({ [READ_KEY]: value }), { ok: true, patch: { [READ_KEY]: value } });
  for (const bad of ['everything', null, true, '']) assert.equal(M.validateGlobalPatch({ [READ_KEY]: bad }).ok, false, String(bad));
  assert.deepEqual(M.validateFolderPatch({ [READ_KEY]: 'all' }), { ok: false, error: `Unsupported setting: ${READ_KEY}` });
});

test("the panel: the choice is on the global page, between the limits and the guard, and not on a folder's", async () => {
  const html = await drawAgents(false);
  const select = /<select [^>]*id="sv-agent-sessions-read"[^>]*>(.*?)<\/select>/s.exec(html)?.[1] ?? '';
  assert.deepEqual(
    [...select.matchAll(/<option value="(\w+)"[^>]*>([^<]*)</g)].map(([, value, label]) => [value, label]),
    [
      ['squad', 'Their squad'],
      ['project', 'Their project'],
      ['all', 'Every project'],
    ],
  );
  for (const words of Object.values(READ_WORDS)) assert.ok(html.includes(`>${words}<`), words);
  const [last, own, guard] = ['sv-agent-sessions-max-running', 'sv-agent-sessions-read', 'sv-agent-sessions-guard'].map((id) => html.indexOf(`id="${id}"`));
  assert.ok(last < own && own < guard);
  assert.equal((await drawAgents(true)).includes('sv-agent-sessions-read'), false);
  assert.deepEqual([CONTROL_IDS[READ_KEY], FALLBACKS[READ_KEY]], ['sv-agent-sessions-read', 'squad']);
});

test('the guard: its words, off by default, and its rules empty, up to 8000 characters, for the whole app', () => {
  for (const key of GUARD_KEYS) {
    assert.equal(field(key).label, GUARD_WORDS[key].label, key);
    assert.equal(field(key).help, GUARD_WORDS[key].help, key);
    assert.equal(field(key).folder, false, key);
  }
  assert.deepEqual([field('agentSessionsGuard').kind, field('agentSessionsGuard').default], ['bool', false]);
  const rules = field('agentSessionsForbid');
  assert.deepEqual([rules.kind, rules.default, rules.maxLength, rules.multiline], ['text', '', 8000, true]);
  for (const key of GUARD_KEYS) {
    for (const value of [key === 'agentSessionsGuard' ? true : 'git +stash', null]) {
      assert.deepEqual(M.validateFolderPatch({ [key]: value }), { ok: false, error: `Unsupported setting: ${key}` }, `${key} ${value}`);
    }
  }
});

test('the guard takes a switch, and its rules one expression per line, trimmed, up to 8000 characters', () => {
  for (const ok of [true, false]) assert.deepEqual(M.validateGlobalPatch({ agentSessionsGuard: ok }), { ok: true, patch: { agentSessionsGuard: ok } });
  for (const bad of ['true', 1, null, '']) assert.equal(M.validateGlobalPatch({ agentSessionsGuard: bad }).ok, false, String(bad));
  const text = '# Mine\r\n!git +stash +list\ngit +stash\n\tgit +clean';
  assert.deepEqual(M.validateGlobalPatch({ agentSessionsForbid: `\n ${text} \n` }), { ok: true, patch: { agentSessionsForbid: text } });
  assert.deepEqual(M.validateGlobalPatch({ agentSessionsForbid: '' }), { ok: true, patch: { agentSessionsForbid: '' } });
  const long = 'x'.repeat(7998) + '\n';
  assert.deepEqual(M.validateGlobalPatch({ agentSessionsForbid: long + 'y' }), { ok: true, patch: { agentSessionsForbid: long + 'y' } });
  assert.deepEqual(M.validateGlobalPatch({ agentSessionsForbid: long + 'yz' }), { ok: false, error: `${GUARD_WORDS.agentSessionsForbid.label} is too long (at most 8000 characters)` });
  for (const bad of ['git\u0000x', 'a\u001bb', 3, null]) assert.equal(M.validateGlobalPatch({ agentSessionsForbid: bad }).ok, false, JSON.stringify(bad));
  // The other text settings stay on one line.
  assert.deepEqual(M.validateGlobalPatch({ preLaunchCmd: 'a\nb' }), { ok: false, error: 'Pre-launch Command must be a single line' });
  assert.deepEqual(M.validateFolderPatch({ worktreeName: 'a\rb' }), { ok: false, error: 'Worktree Name must be a single line' });
});

test('a line of the rules that is not a regular expression is refused, by the number it has as typed', () => {
  const label = GUARD_WORDS.agentSessionsForbid.label;
  assert.deepEqual(M.validateGlobalPatch({ agentSessionsForbid: 'git +stash\n[' }), { ok: false, error: `${label}: line 2 is not a regular expression` });
  assert.deepEqual(M.validateGlobalPatch({ agentSessionsForbid: '\r\n# Mine\r\n!git +(stash\ngit +stash' }), { ok: false, error: `${label}: line 3 is not a regular expression` }, 'an exception too, counted with the empty first line');
  // Comments and empty lines are not rules, as the guard reads them (agent-forbid.js).
  assert.deepEqual(M.validateGlobalPatch({ agentSessionsForbid: '# [\n\n  \ngit +(stash|clean)' }), { ok: true, patch: { agentSessionsForbid: '# [\n\n  \ngit +(stash|clean)' } });
  assert.deepEqual(M.validateGlobalPatch({ agentSessionsForbid: '\n  #[\ngit' }), { ok: true, patch: { agentSessionsForbid: '#[\ngit' } }, 'a comment once trimmed');
  const { DEFAULT_RULES } = require(srcPaths.file('agent-forbid'));
  assert.equal(M.validateGlobalPatch({ agentSessionsForbid: DEFAULT_RULES }).ok, true, 'the built-in list');
  assert.deepEqual(M.validateFolderPatch({ preLaunchCmd: '[' }), { ok: true, patch: { preLaunchCmd: '[' } }, 'only the rules are expressions');
});

test('the labels and the help texts are the exact ones', () => {
  for (const key of KEYS) {
    assert.equal(field(key).label, WORDS[key].label, key);
    assert.equal(field(key).help, WORDS[key].help, key);
  }
});

test('kinds, defaults and limits', () => {
  assert.equal(field('agentSessions').kind, 'bool');
  assert.equal(field('agentSessions').default, true);
  for (const [key, want] of Object.entries(LIMITS)) {
    const f = field(key);
    assert.equal(f.kind, 'int', key);
    assert.deepEqual([f.min, f.max, f.default], [want.min, want.max, want.default], key);
  }
});

test('only agentSessions is a folder setting', () => {
  assert.equal(field('agentSessions').folder, true);
  for (const key of Object.keys(LIMITS)) assert.equal(field(key).folder, false, key);
});

test('each limit takes its minimum and maximum and refuses one step outside', () => {
  for (const [key, { min, max, label }] of Object.entries(LIMITS)) {
    for (const ok of [min, max, min + 1, max - 1]) {
      assert.deepEqual(M.validateGlobalPatch({ [key]: ok }), { ok: true, patch: { [key]: ok } }, `${key} ${ok}`);
    }
    // 0, one under the minimum, one over the maximum, a decimal, a negative
    // number, text, an empty value and the other types: as the other int fields.
    for (const bad of [0, min - 1, max + 1, 1.5, -3, '3', '', ' ', null, undefined, NaN, Infinity, true, [3]]) {
      const res = M.validateGlobalPatch({ [key]: bad });
      assert.equal(res.ok, false, `${key} ${String(bad)}`);
      assert.equal(res.error, `${label} must be a whole number from ${min} to ${max}`, `${key} ${String(bad)}`);
    }
  }
  assert.equal(M.validateGlobalPatch({ agentSessionsMaxChildren: 0 }).ok, false);
  assert.equal(M.validateGlobalPatch({ agentSessionsMaxChildren: 1001 }).ok, false);
});

test("the limits are checked like Max Visible Sessions, the catalog's other int field", () => {
  const same = (bad) => M.validateGlobalPatch({ visibleSessionCount: bad }).ok === M.validateGlobalPatch({ agentSessionsMaxRunning: bad }).ok;
  // Values that fit both ranges or neither fit one: compare the verdicts on the type checks.
  for (const bad of [1.5, -3, '3', '', null, NaN, Infinity, true]) assert.ok(same(bad), String(bad));
});

test('agentSessions takes a switch and nothing else', () => {
  for (const ok of [true, false]) assert.deepEqual(M.validateGlobalPatch({ agentSessions: ok }), { ok: true, patch: { agentSessions: ok } });
  for (const bad of ['true', 1, 0, null, undefined, '']) assert.equal(M.validateGlobalPatch({ agentSessions: bad }).ok, false, String(bad));
});

test('a folder patch takes agentSessions, false and null (use global), and none of the limits', () => {
  assert.deepEqual(M.validateFolderPatch({ agentSessions: false }), { ok: true, patch: { agentSessions: false } });
  assert.deepEqual(M.validateFolderPatch({ agentSessions: true }), { ok: true, patch: { agentSessions: true } });
  assert.deepEqual(M.validateFolderPatch({ agentSessions: null }), { ok: true, patch: { agentSessions: null } });
  assert.equal(M.validateFolderPatch({ agentSessions: 'no' }).ok, false);
  for (const key of Object.keys(LIMITS)) {
    for (const value of [3, null]) {
      const res = M.validateFolderPatch({ [key]: value });
      assert.deepEqual(res, { ok: false, error: `Unsupported setting: ${key}` }, `${key} ${value}`);
    }
  }
  // A patch with a limit among valid keys is refused whole.
  assert.equal(M.validateFolderPatch({ agentSessions: false, agentSessionsMaxDepth: 3 }).ok, false);
});

// --- The values the main process runs with ---

// main.js's SETTING_DEFAULTS, moved to app/setting-defaults.ts.
const { SETTING_DEFAULTS } = require(srcPaths.file('src/main/app/setting-defaults.ts'));

test("SETTING_DEFAULTS has the six settings with the catalog's defaults", () => {
  assert.ok(SETTING_DEFAULTS, 'main.js has SETTING_DEFAULTS');
  assert.equal(SETTING_DEFAULTS.agentSessions, true);
  for (const [key, { default: d }] of Object.entries(LIMITS)) assert.equal(SETTING_DEFAULTS[key], d, key);
  assert.equal(SETTING_DEFAULTS.agentSessionsGuard, false);
  assert.equal(SETTING_DEFAULTS.agentSessionsForbid, '');
  for (const key of [...KEYS, QUOTA_KEY, ...GUARD_KEYS]) assert.equal(SETTING_DEFAULTS[key], field(key).default, key);
});

test('the guard is off and its rules are empty until saved; the saved values win', () => {
  assert.deepEqual(
    GUARD_KEYS.map((k) => resolveEffectiveSettings(SETTING_DEFAULTS, {}, {})[k]),
    [false, ''],
  );
  assert.deepEqual(
    GUARD_KEYS.map((k) => M.effectiveGlobalValues({}, SETTING_DEFAULTS)[k]),
    [false, ''],
  );
  const saved = { agentSessionsGuard: true, agentSessionsForbid: 'git +stash' };
  assert.deepEqual(
    GUARD_KEYS.map((k) => resolveEffectiveSettings(SETTING_DEFAULTS, saved, {})[k]),
    [true, 'git +stash'],
  );
});

test('nothing saved: the defaults; the saved global values win; the catalog agrees', () => {
  const none = resolveEffectiveSettings(SETTING_DEFAULTS, {}, {});
  assert.deepEqual(
    KEYS.map((k) => none[k]),
    [true, 6, 2, 10],
  );
  const saved = resolveEffectiveSettings(SETTING_DEFAULTS, { agentSessions: false, agentSessionsMaxChildren: 20, agentSessionsMaxDepth: 1, agentSessionsMaxRunning: 50 }, {});
  assert.deepEqual(
    KEYS.map((k) => saved[k]),
    [false, 20, 1, 50],
  );
  const phone = M.effectiveGlobalValues({}, SETTING_DEFAULTS);
  assert.deepEqual(
    KEYS.map((k) => phone[k]),
    [true, 6, 2, 10],
  );
});

/** The real patcher over a map, as main.js wires it, and the effective settings of a folder. */
function app(initial = {}) {
  const store = new Map(Object.entries(initial));
  const patcher = createSettingsPatcher({
    getSetting: (k) => store.get(k),
    setSetting: (k, v) => store.set(k, v),
    withTransaction: (fn) => fn(),
    harnessIds: () => ['claude', 'codex'],
    launchableHarnessIds: () => ['claude', 'codex'],
    shellProfileIds: () => [],
    onHarnessesChanged() {},
    onLanguageServers() {},
    emit() {},
  });
  const effective = (folder) => resolveEffectiveSettings(SETTING_DEFAULTS, store.get('global') || {}, folder ? store.get('project:' + folder) || {} : {});
  return { store, patcher, effective };
}
const FOLDER = '/Users/demo/code/app';

test('a folder value of false overrides a global true, and resetting it brings the global back', async () => {
  const { store, patcher, effective } = app();
  assert.deepEqual((await patcher.patch('global', { agentSessions: true })).ok, true);
  assert.equal(effective(FOLDER).agentSessions, true);
  assert.deepEqual((await patcher.patch('project:' + FOLDER, { agentSessions: false })).settings, { agentSessions: false });
  assert.equal(effective(FOLDER).agentSessions, false, 'the folder wins');
  assert.equal(effective('/Users/demo/code/other').agentSessions, true, 'another folder keeps the global value');
  assert.equal(effective().agentSessions, true);
  await patcher.patch('project:' + FOLDER, { agentSessions: null });
  assert.equal('agentSessions' in store.get('project:' + FOLDER), false, "reset removes the folder's value");
  assert.equal(effective(FOLDER).agentSessions, true, 'the global value is back');
});

test('a folder value of true overrides a global false, and the default is on', async () => {
  const { patcher, effective } = app();
  assert.equal(effective(FOLDER).agentSessions, true, 'on by default');
  await patcher.patch('global', { agentSessions: false });
  assert.equal(effective(FOLDER).agentSessions, false);
  await patcher.patch('project:' + FOLDER, { agentSessions: true });
  assert.equal(effective(FOLDER).agentSessions, true);
  await patcher.patch('project:' + FOLDER, { agentSessions: null });
  assert.equal(effective(FOLDER).agentSessions, false);
});

test('saving a folder never writes a limit, and the global limits are not changed by a folder save', async () => {
  const { store, patcher, effective } = app();
  await patcher.patch('global', { agentSessionsMaxDepth: 4 });
  const refused = await patcher.patch('project:' + FOLDER, { agentSessionsMaxDepth: 3 });
  assert.equal(refused.ok, false);
  assert.equal(store.has('project:' + FOLDER), false, 'nothing was written');
  await patcher.patch('project:' + FOLDER, { agentSessions: false });
  assert.deepEqual(store.get('project:' + FOLDER), { agentSessions: false });
  assert.equal(effective(FOLDER).agentSessionsMaxDepth, 4);
});

test('the global limits save through the real patcher, a refused one writes nothing', async () => {
  const { store, patcher, effective } = app();
  assert.equal((await patcher.patch('global', { agentSessionsMaxChildren: 20 })).ok, true);
  assert.equal(effective().agentSessionsMaxChildren, 20);
  for (const bad of [0, 1001, 2.5, -1, '5', '']) {
    assert.equal((await patcher.patch('global', { agentSessionsMaxChildren: bad })).ok, false, String(bad));
  }
  assert.equal(store.get('global').agentSessionsMaxChildren, 20);
});

// --- The panel ---

// The panel is React now: SettingsForm.tsx draws it, behaviour.ts saves it.
const golden = require('../testing/golden');
const { CONTROL_IDS, isTyping: panelIsTyping } = require('../src/renderer/views/settings/behaviour.ts');
const { FALLBACKS } = require('../src/renderer/views/settings/SettingsForm.tsx');

/** The CLIs & sessions sections of the panel, drawn for the global page or for a folder, by the React form. */
async function drawAgents(isProject) {
  const React = require('react');
  const { SettingsForm } = require('../src/renderer/views/settings/SettingsForm.tsx');
  const { KnowledgeStore, ImproverStore } = require('../src/renderer/views/settings/sections.tsx');
  const data = {
    isProject,
    current: { agentSessionsForbid: 'git +stash\n<b>&' },
    globalSettings: {},
    appDefaults: { agentSessions: true, agentSessionsMaxChildren: 6, agentSessionsMaxDepth: 2, agentSessionsMaxRunning: 10, agentSessionsGuard: false },
    harnesses: [],
    shellProfiles: [],
    accent: null,
  };
  const view = await golden.renderReact(
    React.createElement(SettingsForm, {
      data,
      repositoryUrl: 'https://example.com',
      stores: { knowledge: new KnowledgeStore(), improver: new ImproverStore() },
    }),
    {},
  );
  const form = view.container.querySelector('.settings-form');
  // The CLIs & sessions sections only: a folder's page is them; the global page has them in its CLIs & sessions pane.
  const html = isProject ? form.innerHTML : form.querySelector('#sv-pane-agents').innerHTML;
  await view.unmount();
  return html;
}

test("the global page draws the four controls, the section last, with the catalog's words", async () => {
  const html = await drawAgents(false);
  const at = (key) => html.indexOf(`id="${{ agentSessions: 'sv-agent-sessions', agentSessionsMaxChildren: 'sv-agent-sessions-max-children', agentSessionsMaxDepth: 'sv-agent-sessions-max-depth', agentSessionsMaxRunning: 'sv-agent-sessions-max-running' }[key]}"`);
  const positions = KEYS.map(at);
  assert.ok(
    positions.every((p) => p > 0),
    'all four controls are there',
  );
  assert.deepEqual(
    positions,
    [...positions].sort((a, b) => a - b),
    "in the catalog's order",
  );
  assert.ok(html.indexOf(`>${SECTION}<`) > html.indexOf('Session Launch'), 'the section comes after Session Launch');
  assert.ok(html.indexOf(`>${SECTION}<`) < positions[0]);
  for (const key of KEYS) {
    assert.ok(html.includes(`>${WORDS[key].label}<`), `${key}: label`);
    assert.ok(html.includes(`>${WORDS[key].help}<`), `${key}: help`);
  }
  for (const [key, { min, max }] of Object.entries(LIMITS)) {
    // React writes the attributes in its own order (type last).
    const id = `sv-agent-sessions-max-${key.slice('agentSessionsMax'.length).toLowerCase()}`;
    const input = (html.match(/<input [^<>]*>/g) || []).find((tag) => tag.includes(`id="${id}" min="${min}" max="${max}"`)) || '';
    assert.ok(/type="number"/.test(input) && input.includes(`value="${field(key).default}"`), `${key}: number input with its limits`);
  }
});

test('a folder\'s page draws agentSessions with "Use global default" and none of the limits', async () => {
  const html = await drawAgents(true);
  assert.ok(html.includes('id="sv-agent-sessions"'));
  // React writes the attributes in its own order.
  assert.match(html, /<input [^>]*(data-field="agentSessions"[^>]*class="use-global-cb"|class="use-global-cb"[^>]*data-field="agentSessions")/);
  assert.ok(html.includes(`>${SECTION}<`));
  assert.ok(html.includes(`>${WORDS.agentSessions.label}<`));
  for (const key of Object.keys(LIMITS)) {
    assert.ok(!html.includes(WORDS[key].label), `${key}: label is not on the folder page`);
    assert.ok(!html.includes(WORDS[key].help), `${key}: help is not on the folder page`);
  }
  assert.ok(!/sv-agent-sessions-max/.test(html), 'no control of a limit');
});

test("the global page draws the guard's switch and a box of rules, last, with the catalog's words; a folder's page neither", async () => {
  const html = await drawAgents(false);
  const guard = html.indexOf('id="sv-agent-sessions-guard"');
  const rules = html.indexOf('id="sv-agent-sessions-forbid"');
  assert.ok(guard > html.indexOf('id="sv-agent-sessions-max-running"'), 'after the limits');
  assert.ok(rules > guard);
  const guardInput = /<input [^>]*id="sv-agent-sessions-guard"[^>]*>/.exec(html)?.[0] || '';
  assert.ok(/type="checkbox"/.test(guardInput) && !/checked/.test(guardInput), 'a switch, off');
  assert.match(html, /<textarea [^>]*id="sv-agent-sessions-forbid"[^>]*maxlength="8000"[^>]*>git \+stash\n&lt;b&gt;&amp;<\/textarea>/, 'the saved rules, as text');
  for (const key of GUARD_KEYS) {
    assert.ok(html.includes(`>${GUARD_WORDS[key].label}<`), `${key}: label`);
    assert.ok(html.includes(`>${GUARD_WORDS[key].help}<`), `${key}: help`);
  }
  const folder = await drawAgents(true);
  assert.ok(!/sv-agent-sessions-guard|sv-agent-sessions-forbid/.test(folder), "no control of the guard on a folder's page");
  for (const key of GUARD_KEYS) assert.ok(!folder.includes(GUARD_WORDS[key].label), key);
});

test('the panel saves the box of rules when it is left, and leaves it alone while it is typed in', () => {
  const ids = CONTROL_IDS;
  assert.deepEqual([ids.agentSessionsGuard, ids.agentSessionsForbid], ['sv-agent-sessions-guard', 'sv-agent-sessions-forbid']);
  const fallbacks = FALLBACKS;
  assert.deepEqual(
    GUARD_KEYS.map((k) => fallbacks[k]),
    [false, ''],
  );
  const document = { activeElement: null };
  globalThis.document = document;
  const isTyping = panelIsTyping;
  const box = { type: 'textarea' };
  assert.equal(isTyping(box), false);
  document.activeElement = box;
  assert.equal(isTyping(box), true, 'a box being typed in');
  delete globalThis.document;
});

test('the panel knows each control and the fallback of agentSessions and of the limits', () => {
  const ids = CONTROL_IDS;
  assert.deepEqual([ids.agentSessions, ids.agentSessionsMaxChildren, ids.agentSessionsMaxDepth, ids.agentSessionsMaxRunning], ['sv-agent-sessions', 'sv-agent-sessions-max-children', 'sv-agent-sessions-max-depth', 'sv-agent-sessions-max-running']);
  const fallbacks = FALLBACKS;
  assert.deepEqual(
    KEYS.map((k) => fallbacks[k]),
    [true, 6, 2, 10],
  );
});
