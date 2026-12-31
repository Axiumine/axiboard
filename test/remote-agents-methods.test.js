// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired device may do with the agents beside reading them (src/main/remote-agents-*.ts): each method is the
// window's own handler, reached only with the parameters that remote-agents-checks.ts takes.
const test = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { createRemoteApi } = require(srcPaths.file('src/main/remote-api.ts'));

const calls = [];
const getHandler = (channel) => ({
  fn: (_event, ...args) => {
    calls.push([channel, args]);
    return { reached: channel };
  },
});
const every = createRemoteApi({ getHandler });
const before = new Set(every.capabilities());
for (const part of ['profiles', 'knowledge', 'ask', 'learn', 'package', 'quality', 'unattended', 'branch']) require(srcPaths.file(`src/main/remote-agents-${part}.ts`));
const added = every.capabilities().filter((method) => !before.has(method));

const long = (length) => 'x'.repeat(length);
const FOLDER = '/work/fernwood-shop';
const COMMIT = 'a'.repeat(40);
const HASH = 'f'.repeat(64);
const NETWORK = String.raw`\\fileserver\share\notes.md`;

/** A call, and the same one with each of its parameters replaced by what it refuses. */
const taking = (args, ...refused) => ({ ok: [args], bad: refused.map(([at, value]) => args.map((arg, i) => (i === at ? value : arg))) });
const ID = [0, long(201)];
const NO_PARAMS = { ok: [[]], bad: [] };
const ID_ONLY = { ok: [['a1']], bad: [[''], [7], [long(201)], []] };

const draft = {
  name: 'Test writer',
  role: 'Writes tests',
  instructions: 'Write them.',
  cli: 'claude',
  model: 'opus',
  effort: 'high',
  claudeConfigDir: '',
  permissions: { permissionMode: 'acceptEdits', codexSandbox: 'read-only', codexApproval: 'never', dangerouslySkipPermissions: false },
  toolGroups: null,
  callable: true,
  proposes: false,
  icon: 'sparkle',
  color: 'indigo',
};
const badDrafts = [
  { ...draft, approved: true },
  { ...draft, name: long(1000) },
  { ...draft, cli: 'bash' },
  { ...draft, permissions: { permissionMode: 'anything' } },
  { ...draft, permissions: { allow: ['Bash'] } },
  { ...draft, toolGroups: ['screen-hands'] },
  { ...draft, callable: 'yes' },
  { ...draft, icon: 'skull' },
  null,
];
const memory = { text: 'Small steps.', kind: 'lesson', projectId: null, repository: null, pinned: true, evidence: ['src/cart.ts:12'] };
const skill = { name: 'ship', description: 'Ships.', body: 'Ship it.' };
const action = { id: 'x1', name: 'Check', prompt: 'Check it.', opens: 'session', shortcut: '' };
const ask = { profileId: 'a1', selection: '', fromSessionId: null, question: 'Why?', projectId: 'p1', mayRead: false, readOnly: true, actionId: 'x1' };
const preview = { profileId: 'a1', selection: 'const a = 1;', fromSessionId: 's1' };
const review = { sessionId: 's1', profileId: 'a1', cli: 'codex', folder: FOLDER };
const landing = { projectId: 'p1', folderPath: FOLDER, commit: COMMIT };
const rule = { pattern: 'src/db/', profileId: 'a1' };
const duel = { projectId: 'p1', title: 'Cart', prompt: 'Fix the total.', profileIds: ['a1', 'a2'], folder: FOLDER };
const trial = {
  id: 't1',
  name: 'Total',
  request: 'Fix the total.',
  projectId: 'p1',
  folder: FOLDER,
  commit: 'main',
  expectations: [
    { kind: 'command', command: 'npm test', minutes: 5 },
    { kind: 'present', text: 'total', file: '' },
    { kind: 'absent', text: 'todo', file: 'src/cart.ts' },
    { kind: 'review', criteria: 'Small', reviewerId: '' },
  ],
};
const trialDraft = { projectId: 'p1', folder: FOLDER, head: 'abc', base: 'main', title: 'Cart' };
const handOver = { projectId: 'p1', repository: FOLDER, entryIds: ['e1'], profileId: 'a1', startAt: 1, until: 2, parallel: 1 };
const settings = { reserveDay: 10, reserveNight: 0, nightFrom: '22:00', nightTo: '07:00', unread: 'hold', morningAt: '' };

/** As it arrives: a field that is not sent is not there. */
const without = (value, key) => Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
const object = (value, ...refused) => taking([value], ...refused.map((bad) => [0, bad]));

const METHODS = {
  'get-agent-profiles': NO_PARAMS,
  'get-agent-profile': ID_ONLY,
  'create-agent-profile': { ok: [[{}], [{ ...draft, templateId: 'reviewer' }]], bad: [...badDrafts.map((bad) => [bad]), [{ templateId: '' }], []] },
  'update-agent-profile': taking(['a1', draft], ID, ...badDrafts.map((bad) => [1, bad]), [1, { templateId: 'reviewer' }]),
  'approve-agent-profile': ID_ONLY,
  'duplicate-agent-profile': ID_ONLY,
  'set-agent-profile-status': taking(['a1', 'archived'], ID, [1, 'deleted']),
  'move-agent-profile': taking(['a1', 0], ID, [1, -1], [1, 1.5]),
  'reset-agent-profile': ID_ONLY,
  'delete-agent-profile': ID_ONLY,
  'get-agent-revisions': ID_ONLY,
  'restore-agent-revision': taking(['a1', 2], ID, [1, '2']),
  'get-agent-sessions': taking(['a1', 0], ID, [1, -1]),
  'get-agent-templates': NO_PARAMS,
  'get-agent-tool-sets': NO_PARAMS,
  'get-agent-context': {
    ok: [
      ['a1', 'p1'],
      ['a1', null],
    ],
    bad: [['a1', ''], ['', null], ['a1']],
  },
  'set-agent-default': {
    ok: [
      ['project', 'p1', 'a1'],
      ['track', 't1', null],
    ],
    bad: [
      ['folder', 'p1', 'a1'],
      ['project', '', 'a1'],
      ['project', 'p1', 7],
    ],
  },

  'get-agent-memory': ID_ONLY,
  'add-agent-memory': taking(
    ['a1', memory],
    ID,
    [1, {}],
    [1, { ...memory, state: 'kept' }],
    [1, { ...memory, kind: 'order' }],
    [1, { ...memory, text: long(100_000) }],
    [1, { ...memory, evidence: [NETWORK] }],
    [1, { ...memory, evidence: [` "${NETWORK}`] }],
    [1, { ...memory, evidence: ['//fileserver/share'] }],
    [1, { ...memory, evidence: [''] }],
    [1, { ...memory, repository: '' }],
  ),
  'change-agent-memory': {
    ok: [
      ['m1', {}],
      ['m1', { pinned: false }],
    ],
    bad: [
      ['m1', { approved: true }],
      ['m1', { evidence: [NETWORK] }],
      ['', {}],
      ['m1', null],
    ],
  },
  'decide-agent-memory': taking(['m1', true], ID, [1, 'yes']),
  'remove-agent-memory': ID_ONLY,
  'get-agent-skills': ID_ONLY,
  'save-agent-skill': {
    ok: [
      ['a1', skill],
      ['a1', { ...skill, id: 'k1' }],
    ],
    bad: [
      ['a1', { ...skill, on: true }],
      ['a1', { name: 'ship', body: 'x' }],
      ['a1', { ...skill, body: long(1_000_000) }],
      ['', skill],
    ],
  },
  'decide-agent-skill': taking(['k1', true, { ...skill, filesHash: '' }], ID, [1, 1], [2, null], [2, { ...skill, id: 'k1' }], [2, { name: 'ship' }], [2, { ...skill, filesHash: 7 }]),
  'set-agent-skill-on': taking(['k1', false], ID, [1, 0]),
  'remove-agent-skill': ID_ONLY,
  'get-importable-skills': { ok: [['p1'], [null]], bad: [[''], [undefined], []] },
  'import-agent-skills': taking(['a1', [`${FOLDER}/.claude/skills/ship`]], ID, [1, ['ship']], [1, FOLDER], [1, new Array(101).fill(FOLDER)]),
  'get-agent-actions': { ok: [['a1'], [null]], bad: [[''], []] },
  'save-agent-action': {
    ok: [
      ['a1', action],
      ['a1', { name: 'Check', prompt: 'p' }],
    ],
    bad: [
      ['a1', { name: 'Check' }],
      ['a1', { ...action, opens: 'window' }],
      ['a1', { ...action, name: long(61) }],
      ['a1', { ...action, sortOrder: 1 }],
      ['', action],
    ],
  },
  'remove-agent-action': ID_ONLY,
  'move-agent-action': taking(['x1', 1], ID, [1, -1]),
  'get-agent-repositories': NO_PARAMS,
  'check-agent-memory': ID_ONLY,
  'verify-agent-memory': taking(['a1', true], ID, [1, null]),
  'get-agent-memory-move': {
    ok: [
      ['m1', null],
      ['m1', `${FOLDER}/CLAUDE.md`],
    ],
    bad: [
      ['m1', 'CLAUDE.md'],
      ['', null],
    ],
  },
  'move-agent-memory': taking(['m1', `${FOLDER}/CLAUDE.md`, '# Notes'], ID, [1, null], [1, 'CLAUDE.md'], [2, 7], [2, long(10_000_000)]),
  'get-agent-learnings': ID_ONLY,
  'propose-agent-note': taking(['a1', { projectId: 'p1', kind: 'retried', subject: 'npm test' }], ID, [1, { projectId: 'p1', kind: 'guess', subject: 's' }], [1, { projectId: 'p1', kind: 'retried' }], [1, { projectId: 'p1', kind: 'retried', subject: 's', text: 't' }]),
  'get-invalid-references': ID_ONLY,

  'preview-agent-ask': object(preview, { ...preview, question: 'x' }, { profileId: 'a1', selection: '' }, { ...preview, selection: long(200_001) }, { ...preview, fromSessionId: '' }),
  'prepare-agent-ask': { ok: [[ask], [without({ ...ask, projectId: null, fromSessionId: 's1' }, 'actionId')]], bad: [{ ...ask, continueFrom: 's1' }, { ...ask, question: long(8001) }, { ...ask, mayRead: 'yes' }, without(ask, 'readOnly'), preview].map((bad) => [bad]) },
  'get-agent-ask-origin': ID_ONLY,
  'insert-agent-answer': { ok: [['s1', 'copy']], bad: [['s1', 'paste'], ['s1', 'send'], ['s1'], ['', 'copy']] },
  'insert-agent-request': {
    ok: [['s1', 'a1', 'copy']],
    bad: [
      ['s1', 'a1', 'paste'],
      ['s1', 'a1'],
      ['', 'a1', 'copy'],
      ['s1', '', 'copy'],
    ],
  },

  'prepare-agent-learn': {
    ok: [
      [{ kind: 'session', sessionId: 's1', profileId: 'a1', cli: 'claude' }],
      [{ kind: 'skill', sessionId: 's1', profileId: 'a1' }],
      [{ kind: 'questions', description: 'Writes tests.' }],
      [{ kind: 'draft', description: 'Writes tests.', answers: [{ question: 'Which?', answer: '' }] }],
      [{ kind: 'project', projectId: 'p1' }],
      [{ kind: 'tidy', profileId: 'a1' }],
      [{ kind: 'lessons', projectId: 'p1', phaseId: 'f1', profileId: 'a1' }],
    ],
    bad: [
      { kind: 'other' },
      { kind: 'constructor' },
      null,
      { kind: 'session', sessionId: 's1' },
      { kind: 'tidy', profileId: 'a1', sessionId: 's1' },
      { kind: 'tidy', profileId: 'a1', cli: 'bash' },
      { kind: 'questions', description: '' },
      { kind: 'draft', description: 'd', answers: new Array(4).fill({ question: 'q', answer: 'a' }) },
      { kind: 'draft', description: 'd', answers: [{ question: 'q' }] },
    ].map((bad) => [bad]),
  },
  'send-agent-learn': ID_ONLY,
  'cancel-agent-learn': ID_ONLY,
  'apply-agent-learn': {
    ok: [
      ['l1', { kind: 'create', name: 'Tester', role: 'Tests', commands: [0], memories: [] }],
      ['l1', { kind: 'change', index: 1 }],
    ],
    bad: [
      ['l1', { kind: 'create', name: 'Tester' }],
      ['l1', { kind: 'change', index: -1 }],
      ['l1', { kind: 'change', index: 0, all: true }],
      ['l1', { kind: 'delete' }],
      ['', { kind: 'change', index: 0 }],
    ],
  },

  'preview-agent-export': taking(['a1', false], ID, [1, 'no']),
  'get-importable-subagents': ID_ONLY,
  'read-importable-subagent': { ok: [[`${FOLDER}/.claude/agents/helper.md`]], bad: [['helper.md'], [''], []] },
  'import-agent': ID_ONLY,

  'preview-agent-review': { ok: [[review], [{ sessionId: 's1', profileId: 'a1' }]], bad: [{ sessionId: 's1' }, { ...review, cli: 'bash' }, { ...review, folder: 'shop' }, { ...review, prompt: 'x' }].map((bad) => [bad]) },
  'ask-agent-review': object(review, { ...review, send: true }),
  'get-agent-reviews': ID_ONLY,
  'get-agent-landing-settings': ID_ONLY,
  'set-agent-landing-rules': taking(['p1', [rule]], ID, [1, rule], [1, [{ pattern: 'x' }]], [1, [{ ...rule, on: true }]], [1, [{ ...rule, pattern: long(301) }]], [1, new Array(51).fill(rule)]),
  'set-agent-project-role': {
    ok: [
      ['p1', 'fixer', 'a1'],
      ['p1', 'factory:security', null],
    ],
    bad: [
      ['p1', 'factory:other', 'a1'],
      ['p1', 'boss', null],
      ['', 'fixer', null],
      ['p1', 'fixer', ''],
    ],
  },
  'check-agent-landing': { ok: [[landing], [{ projectId: 'p1', folderPath: '', commit: '' }]], bad: [{ ...landing, commit: 'abc' }, { ...landing, folderPath: 'shop' }, { projectId: 'p1' }, { ...landing, force: true }].map((bad) => [bad]) },
  'allow-agent-landing': object(landing, { ...landing, commit: '' }, { ...landing, folderPath: '' }),
  'get-agent-duel-repositories': ID_ONLY,
  'start-agent-duel': object(duel, { ...duel, profileIds: ['a1'] }, { ...duel, profileIds: ['a1', 'a2', 'a3'] }, { ...duel, profileIds: ['a1', ''] }, { ...duel, prompt: '' }, { ...duel, title: long(121) }, { ...duel, folder: 'shop' }, { ...duel, permissions: {} }),
  'get-agent-duel': ID_ONLY,
  'keep-agent-duel': {
    ok: [
      ['d1', 0],
      ['d1', 1],
    ],
    bad: [
      ['d1', 2],
      ['d1', '0'],
      ['', 0],
    ],
  },
  'get-agent-resume-note': ID_ONLY,
  'dismiss-agent-resume-note': ID_ONLY,
  'get-agent-trials': ID_ONLY,
  'get-agent-trial-folders': ID_ONLY,
  'save-agent-trial': taking(
    ['a1', trial],
    ID,
    [1, { ...trial, expectations: [{ kind: 'shell' }] }],
    [1, { ...trial, expectations: [{ kind: 'toString' }] }],
    [1, { ...trial, expectations: [null] }],
    [1, { ...trial, expectations: [{ kind: 'command', command: 'x', minutes: 0 }] }],
    [1, { ...trial, expectations: [{ kind: 'present', text: 't' }] }],
    [1, { ...trial, folder: 'shop' }],
    [1, { ...trial, extra: 1 }],
    [1, { name: 'x' }],
  ),
  'remove-agent-trial': ID_ONLY,
  'draft-agent-trial': {
    ok: [[trialDraft], [{ projectId: 'p1', folder: FOLDER, head: 'abc', title: 't' }]],
    bad: [
      { ...trialDraft, folder: 'shop' },
      { ...trialDraft, head: '' },
      { ...trialDraft, extra: 1 },
    ].map((bad) => [bad]),
  },
  'plan-agent-trials': ID_ONLY,
  'start-agent-trials': ID_ONLY,
  'stop-agent-trials': NO_PARAMS,
  'decide-agent-trials': taking(['r1', true], ID, [1, 'yes']),
  'propose-agent-instructions': taking(['a1', 'Be brief.'], ID, [1, 7], [1, long(1_000_000)]),
  'decide-agent-proposal': taking(['a1', false], ID, [1, 0]),
  'plan-agent-calibration': taking(['a1', 't1', FOLDER], ID, [1, ''], [2, 'shop']),
  'start-agent-calibration': taking(['a1', 't1', FOLDER], ID, [1, ''], [2, 'shop']),
  'get-agent-results': ID_ONLY,

  'get-unattended-settings': NO_PARAMS,
  'save-unattended-settings': { ok: [[settings], [{}], [{ morningAt: '08:30' }]], bad: [{ reserveDay: 101 }, { reserveNight: -1 }, { nightFrom: '24:00' }, { nightTo: '' }, { unread: 'skip' }, { morningAt: '8' }, { wake: true }].map((bad) => [bad]) },
  'get-agent-usage': ID_ONLY,
  'set-agent-weekly-limit': taking(['a1', 0], ID, [1, -1]),
  'get-unattended-state': NO_PARAMS,
  'cancel-session-wait': ID_ONLY,
  'get-continue-at': ID_ONLY,
  'continue-at-reset': ID_ONLY,
  'get-hand-over-choices': ID_ONLY,
  'hand-over-tonight': { ok: [[handOver], [without(handOver, 'repository')]], bad: [{ ...handOver, parallel: 0 }, { ...handOver, parallel: 100 }, { ...handOver, entryIds: [''] }, { ...handOver, repository: 'shop' }, without(handOver, 'profileId'), { ...handOver, permissions: {} }].map((bad) => [bad]) },
  'change-night-item': taking(['n1', { profileId: 'a2', startAt: 1 }], ID, [1, { parallel: 2 }], [1, { until: -1 }]),
  'cancel-night-item': ID_ONLY,
  'send-back-pull-request': taking(['p1', 'https://example.com/fernwood/shop/pull/1'], ID, [1, ''], [1, long(2001)]),
  'get-morning-summary': NO_PARAMS,

  'get-branch-report': { ok: [['s1'], ['s1', FOLDER], ['s1', null]], bad: [['s1', 'shop'], [''], ['s1', FOLDER, 'x']] },
  'draft-branch-findings': {
    ok: [
      ['s1', 'copy'],
      ['s1', 'copy', FOLDER],
    ],
    bad: [['s1', 'paste'], ['s1', 'send'], ['s1'], ['s1', 'copy', 'shop']],
  },
  'prepare-red-proof': { ok: [['s1'], ['s1', FOLDER]], bad: [['s1', 'shop'], ['']] },
  'run-red-proof': {
    ok: [
      ['s1', 'npm test'],
      ['s1', 'npm test', FOLDER],
    ],
    bad: [['s1', ''], ['s1', long(20_001)], ['s1', 'npm test', 'shop'], ['s1']],
  },
  'cancel-red-proof': NO_PARAMS,
  'get-file-sessions': { ok: [[`${FOLDER}/src/cart.ts`]], bad: [['src/cart.ts'], []] },
  'get-agent-experience': ID_ONLY,
  'get-file-conflicts': NO_PARAMS,
};

test('every method the parts add is tried here', () => {
  // With no engine bound, the two ways of import and the export of a device are tried in agent-package-service.test.js.
  assert.deepEqual(Object.keys(METHODS).sort(), added.filter((method) => !/^(save-agent-export-to|read-agent-import(-text)?)$/.test(method)).sort());
});

for (const [method, { ok, bad }] of Object.entries(METHODS)) {
  test(`${method} reaches the window's handler only with what it takes`, async () => {
    for (const args of ok) {
      calls.length = 0;
      assert.deepEqual(await every.call(method, args), { result: { reached: method } }, JSON.stringify(args).slice(0, 200));
      assert.deepEqual(calls, [[method, args]]);
    }
    calls.length = 0;
    for (const args of [...bad, [...ok[0], ...new Array(5).fill(null)]]) {
      assert.match((await every.call(method, args)).error, /^Wrong parameter/, JSON.stringify(args).slice(0, 200));
    }
    assert.deepEqual(calls, []);
  });
}

test('an object with a field nobody listed is refused by every method that takes one', async () => {
  for (const [method, { ok }] of Object.entries(METHODS)) {
    for (const [at, arg] of ok[0].entries()) {
      if (!arg || typeof arg !== 'object' || Array.isArray(arg)) continue;
      const args = ok[0].map((value, i) => (i === at ? { ...value, unlisted: true } : value));
      assert.match((await every.call(method, args)).error, /^Wrong parameter/, method);
    }
  }
});

test('export and import of a device say so while the agents are not ready', async () => {
  const error = { result: { error: 'The agents are not ready on this computer yet.' } };
  assert.deepEqual(await every.call('read-agent-import', [{ kind: 'file', path: `${__dirname}/remote-agents-methods.test.js` }]), error);
  assert.deepEqual(await every.call('read-agent-import-text', [{ name: 'helper.md', text: '' }]), error);
  assert.deepEqual(await every.call('save-agent-export-to', ['a1', false, HASH, __dirname]), error);
});

test('a phone hears that the work with nobody there changed', () => {
  assert.equal(every.forwardsEvent('unattended-changed'), true);
});

test('a session that may use the screen gets no words the computer would write for a device', async () => {
  const api = createRemoteApi({ getHandler, isScreenOpenTo: (id) => id === 's1' });
  calls.length = 0;
  for (const [method, args] of [
    ['continue-at-reset', ['s1']],
    ['send-back-pull-request', ['s1', 'https://example.com/fernwood/shop/pull/1']],
  ]) {
    assert.match((await api.call(method, args)).error, /may use the screen of the computer now, so nothing is sent to it/, method);
    assert.deepEqual(await api.call(method, ['s2', ...args.slice(1)]), { result: { reached: method } });
  }
  // What a device takes into its own box is not typed, and waiting can always be called off.
  assert.deepEqual(await api.call('insert-agent-answer', ['s1', 'copy']), { result: { reached: 'insert-agent-answer' } });
  assert.deepEqual(await api.call('cancel-session-wait', ['s1']), { result: { reached: 'cancel-session-wait' } });
  assert.deepEqual(
    calls.map(([channel]) => channel),
    ['continue-at-reset', 'send-back-pull-request', 'insert-agent-answer', 'cancel-session-wait'],
  );
});
