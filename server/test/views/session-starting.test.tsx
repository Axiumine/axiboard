// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starting and going on: the desktop's options with their rules, a session that never saved a message started again, an
// archived one resumed, and what stands under the chat of a stopped one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldsOf } from '../../../src/common/unknown-values';
import { createPreferences } from '../../src/ui/preferences';
import { useCodexModels } from '../../src/views/sessions/codex-models';
import { VIEWS } from '../../src/views/sessions/index';
import { agentOptions } from '../../src/views/sessions/new-agent';
import { editedOptions, formFields, optionFields, optionsOf, optionsProblem } from '../../src/views/sessions/options-form';
import { resume } from '../../src/views/sessions/session-actions';
import { menuOf, type MenuFacts } from '../../src/views/sessions/session-menu';
import { rememberStart, resumeSession } from '../../src/views/sessions/start-again';
import { createFakeLink, type Answers, type FakeLinkOptions } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';
import { fakeDeps } from './support/fakes';
import { shifted, viewIn } from './support/pick';
import { renderView } from './support/screens';

const view = viewIn(VIEWS, 'sessions.chat');

const codex = [
  { slug: 'gpt-x', visible: true, efforts: ['low', 'high'] },
  { slug: 'hidden', visible: false, efforts: [] },
];

const field = (runtime: string, id: string, values: Record<string, unknown>) => optionFields(runtime, values, { codex }).find((one) => one.id === id);

test('the permission modes have "Dangerous Skip", each said with what it means', () => {
  const skipping = field('claude', 'permissionMode', { dangerouslySkipPermissions: true });
  assert.equal(skipping?.value, 'dangerous-skip');
  assert.equal(skipping.help, 'Skip all permission prompts');
  assert.equal(field('claude', 'permissionMode', {})?.help, 'Axiboard adds nothing. Recent versions start in Auto');
  assert.equal(field('claude', 'permissionMode', { permissionMode: 'default' })?.help, 'Asks before most edits, commands and network use');
  assert.equal(field('claude', 'permissionMode', { permissionMode: 'nonsense' })?.help, '');
  assert.deepEqual(optionsOf('claude', { permissionMode: 'dangerous-skip' }, {}), { permissionMode: null, dangerouslySkipPermissions: true });
  assert.deepEqual(optionsOf('claude', { permissionMode: 'plan' }, { dangerouslySkipPermissions: true }), { permissionMode: 'plan', dangerouslySkipPermissions: false });
  assert.deepEqual(optionsOf('claude', {}, { claudeConfigDir: '' }), { claudeConfigDir: '' });
});

test('an effort the model of Codex does not take goes back to Default, and is said', () => {
  const limited = field('codex', 'codexEffort', { codexModel: 'gpt-x', codexEffort: 'low' });
  assert.equal(limited?.value, 'low');
  assert.ok(limited.kind === 'choice' && limited.choices.find((choice) => choice.id === 'max')?.disabled);
  const dropped = field('codex', 'codexEffort', { codexModel: 'gpt-x', codexEffort: 'max' });
  assert.equal(dropped?.value, '');
  assert.match(dropped.help ?? '', /does not support max/);
  // The form keeps what was picked before the model changed: that level reads as the Default that is sent.
  assert.ok(dropped.kind === 'choice' && dropped.choices.find((choice) => choice.id === 'max')?.title === 'Default');
  // An agent's own effort that went back to Default is sent as a change, and what the user set stays.
  assert.deepEqual(editedOptions('codex', { given: { codexEffort: 'max' }, own: { codexModel: 'gpt-x' }, codex }), { codexEffort: '', codexModel: 'gpt-x' });
  assert.equal(field('codex', 'codexEffort', { codexModel: 'hidden', codexEffort: 'max' })?.value, 'max');
  assert.equal(field('codex', 'codexEffort', { codexModel: 'other', codexEffort: 'max' })?.value, 'max');
  assert.match(field('codex', 'codexModel', {})?.help ?? '', /Such as gpt-x\./);
  assert.deepEqual(optionsOf('codex', { codexModel: 'gpt-x', codexEffort: 'max' }, {}, { codex }), { codexModel: 'gpt-x', codexEffort: '' });
});

test('the optional fields without a value wait behind "More options"', () => {
  const ids = (given: Record<string, unknown>, own: Record<string, boolean> = {}) => formFields('opencode', { given, own, shape: {} }).map((one) => one.id);
  assert.deepEqual(ids({}), ['dangerouslySkipPermissions', 'more']);
  assert.deepEqual(ids({}, { more: true }), ['dangerouslySkipPermissions', 'more', 'opencodeModel', 'opencodeEffort', 'preLaunchCmd']);
  assert.deepEqual(ids({ opencodeModel: 'a', opencodeEffort: 'b', preLaunchCmd: 'c' }), ['dangerouslySkipPermissions', 'opencodeModel', 'opencodeEffort', 'preLaunchCmd']);
});

test('what is written is trimmed, and refused as the desktop refuses it', () => {
  assert.deepEqual(optionsOf('claude', { model: '  opus ' }, {}), { model: 'opus' });
  assert.equal(optionsProblem('claude', { model: 'opus', worktree: true }), '');
  assert.match(optionsProblem('claude', { model: 'a\nb' }), /must be a single line/);
  assert.match(optionsProblem('claude', { appendSystemPrompt: 'a\u0007' }), /unsafe characters/);
  // A default that says nothing is shown as empty, and is no fault.
  assert.equal(field('claude', 'model', { model: null })?.value, '');
  assert.deepEqual(optionsOf('claude', {}, { model: null }), { model: null });
  assert.equal(optionsProblem('claude', { model: null }), '');
});

test('a permission an agent is given is sent as the mode and the skip flag together', () => {
  const options = { permissionMode: 'plan', dangerouslySkipPermissions: false, model: 'opus' };
  const chosen = { permissionMode: 'plan', dangerouslySkipPermissions: false };
  assert.deepEqual(agentOptions('a1', options, { permissionMode: 'plan' }), { agentProfileId: 'a1', ...chosen, agentOverrides: chosen });
});

function Catalog() {
  const models = useCodexModels();
  return <text>{models.map(({ slug, visible, efforts }) => `${slug}:${visible}:${efforts.join('+')}`).join(' ') || 'no models'}</text>;
}

async function catalog(answers: Answers, options?: FakeLinkOptions): Promise<string> {
  const screen = await renderInShell(<Catalog />, createHosts(createFakeLink(answers, options), 'sessions.new', {}), { width: 60, height: 4 });
  const frame = await screen.frame();
  await screen.destroy();
  return frame;
}

test("Codex's catalog is read where there is one", async () => {
  assert.match(await catalog({ 'get-codex-models': [{ slug: 'a', visible: true, efforts: ['low', 3] }, { slug: 7 }, { slug: 'b' }] }), /a:true:low b:false:/);
  assert.match(await catalog({ 'get-codex-models': {} }), /no models/);
  assert.match(await catalog({}), /no models/);
  assert.match(await catalog({}, { missing: ['get-codex-models'] }), /no models/);
});

const start = { mode: 'new', projectPath: '/w', runtime: 'claude', initialPrompt: 'Go' };
const saved = [{ folder: 'f', projectPath: '/w', sessions: [{ sessionId: 'saved', projectPath: '/w' }] }];
const nothingSaved = (spec: unknown) => (fieldsOf(spec)['mode'] === 'resume' ? { error: 'Nothing saved' } : { sessionId: 'n1' });

test('a session started here that never saved a message is started again as it was', async () => {
  const preferences = createPreferences(null);
  rememberStart(preferences, 's1', { ...start, planItem: { file: 'plan', itemText: 'x' } });
  rememberStart(preferences, 's2', { mode: 'resume', sessionId: 's2' });
  rememberStart(undefined, 's3', start);
  const link = createFakeLink({ 'launch-session': nothingSaved, 'get-projects': saved });
  assert.equal(await resumeSession(link, preferences, { sessionId: 's1' }), 'n1');
  assert.deepEqual(link.callsOf('launch-session').at(-1), [start]);
  // The new one is kept too: it may end before it saves anything.
  assert.equal(await resumeSession(link, preferences, { sessionId: 'n1', options: { model: 'opus' } }), 'n1');
  assert.deepEqual(link.callsOf('launch-session').at(-1), [{ ...start, options: { model: 'opus' } }]);
  await assert.rejects(resumeSession(link, preferences, { sessionId: 's2' }), /Nothing saved/);
  await assert.rejects(resumeSession(link, undefined, { sessionId: 's1' }), /Nothing saved/);
  rememberStart(preferences, 'saved', start);
  await assert.rejects(resumeSession(link, preferences, { sessionId: 'saved' }), /Nothing saved/);
  link.answer('get-projects', () => Promise.reject(new Error('busy')));
  await assert.rejects(resumeSession(link, preferences, { sessionId: 'n1' }), /Nothing saved/);
});

test('one started again keeps its agent under what is picked, once, and in place of the old one', async () => {
  const preferences = createPreferences(null);
  rememberStart(preferences, 'a1', { ...start, options: { agentProfileId: 'x', model: 'a' } });
  const link = createFakeLink({ 'launch-session': nothingSaved, 'get-projects': [] });
  const asked = { sessionId: 'a1', options: { model: 'b' } };
  // A second press while it is on its way starts nothing more.
  assert.deepEqual(await Promise.all([resumeSession(link, preferences, asked), resumeSession(link, preferences, asked)]), ['n1', 'n1']);
  assert.equal(link.callsOf('launch-session').length, 2);
  assert.deepEqual(link.callsOf('launch-session').at(-1), [{ ...start, options: { agentProfileId: 'x', model: 'b' } }]);
  await assert.rejects(resumeSession(link, preferences, { sessionId: 'a1' }), /Nothing saved/);
});

test('what the file holds of the starts is taken only as what they were', () => {
  const preferences = createPreferences(null);
  preferences.kept.set(() => ({ 'starts.kept': { bad: 3, ok: start } }));
  rememberStart(preferences, 'x', start);
  assert.deepEqual(Object.keys(fieldsOf(preferences.kept.get()['starts.kept'])), ['ok', 'x']);
  preferences.kept.set(() => ({ 'starts.kept': 5 }));
  rememberStart(preferences, 'y', start);
  assert.deepEqual(Object.keys(fieldsOf(preferences.kept.get()['starts.kept'])), ['y']);
});

test('a resume takes an archived session out of the archive first, looked up where only its id is known', async () => {
  const stored = [{ folder: 'f', projectPath: '/w', sessions: [{ sessionId: 'old', projectPath: '/w', archived: 1 }] }];
  const deps = fakeDeps({ 'get-projects': stored, 'archive-session': null, 'launch-session': { sessionId: 'old' } });
  await resume(deps, { sessionId: 'old', projectPath: '' });
  assert.deepEqual(
    deps.link.calls.map((call) => call.method),
    ['get-projects', 'archive-session', 'launch-session'],
  );
  const refused = fakeDeps({ 'archive-session': { error: 'no' } });
  await resume(refused, { sessionId: 'old', projectPath: '/w', archived: 1 });
  assert.equal(refused.link.callsOf('launch-session').length, 0);
  const unread = fakeDeps({ 'launch-session': { sessionId: 'x' } });
  await resume(unread, { sessionId: 'x', projectPath: '' });
  assert.equal(unread.link.callsOf('launch-session').length, 1);
});

test('options the desktop refuses resume nothing', async () => {
  const deps = fakeDeps({ 'launch-session': { sessionId: 's1' } });
  await resume(deps, { sessionId: 's1', projectPath: '/w' }, { model: 'a\u0007' });
  await resume(deps, { sessionId: 's1', projectPath: '/w', runtime: 'codex' }, { codexModel: 'a\nb' });
  assert.equal(deps.link.calls.length, 0);
  assert.equal(deps.dialogs.notices.length, 2);
  await resume(deps, { sessionId: 's1', projectPath: '/w' }, { model: 'opus' });
  assert.deepEqual(deps.link.callsOf('launch-session'), [[{ mode: 'resume', sessionId: 's1', options: { model: 'opus' } }]]);
});

const facts: MenuFacts = { running: false, unread: false, projects: [], later: undefined, pulls: [], changed: false };

test('an engine with no catalog and no Later offers neither, and an archived session says what resume does', () => {
  const deps = fakeDeps({}, [], { missing: ['get-command-catalog', 'set-session-later'] });
  const items = menuOf(deps, { sessionId: 's1', projectPath: '/w', archived: 1 }, facts);
  assert.equal(items.find((item) => item.id === 'resume')?.title, 'Unarchive & resume');
  assert.ok(!items.some((item) => item.id === 'commands' || item.id === 'later'));
  assert.ok(!menuOf(deps, { sessionId: 's2', projectPath: '/w' }, facts).some((item) => item.id === 'later'));
  // Nor are the commands of an archived one offered: a project's view of them would show another session's.
  assert.ok(!menuOf(fakeDeps(), { sessionId: 's3', projectPath: '/w', archived: 1 }, facts).some((item) => item.id === 'commands'));
});

function chat(session: Record<string, unknown>, states: unknown = []) {
  return createFakeLink({
    'get-projects': [{ folder: 'f', projectPath: '/w', sessions: [{ sessionId: 's1', projectPath: '/w', name: 'Fix', ...session }] }],
    'get-project-tree': { projects: [] },
    'get-session-states': states,
    'get-session-notices': {},
    'get-confirmations': [],
    'read-session-tail': { error: 'Session not found in cache' },
    'launch-session': { sessionId: 'n1' },
    'archive-session': null,
  });
}

const size = { width: 80, height: 24 };

test('under the chat of a stopped session: resume, resume with options and fork', async () => {
  const link = chat({});
  const screen = await renderView(view, { sessionId: 's1' }, link, size);
  assert.match(await screen.frame(), /Closed\s+r Resume\s+o Resume with options…\s+F Fork/);
  await screen.press('o');
  assert.deepEqual(screen.place().target.focusOn, { resume: 's1' });
  await shifted(screen, 'f');
  await screen.click('F Fork');
  await screen.click('r Resume');
  await screen.click('o Resume with');
  assert.deepEqual(
    link.callsOf('launch-session').map(([spec]) => fieldsOf(spec)['mode']),
    ['fork', 'fork', 'resume'],
  );
});

test('an archived one says so; one that runs, or is in no list, has nothing under its chat', async () => {
  const link = chat({ archived: 1, runtime: 'opencode' });
  const old = await renderView(view, { sessionId: 's1' }, link, size);
  const frame = await old.frame();
  assert.match(frame, /Archived\s+r Unarchive & resume/);
  assert.doesNotMatch(frame, /F Fork/);
  await old.click('r Unarchive & resume');
  assert.deepEqual(link.callsOf('archive-session'), [['s1', 0]]);
  for (const [states, sessionId, shown] of [
    [[{ sessionId: 's1' }], 's1', false],
    [[{ sessionId: 's1', exited: true }], 's1', true],
    [null, 's1', true],
    [[], 'gone', false],
  ] as const) {
    const screen = await renderView(view, { sessionId }, chat({}, states), size);
    assert.equal((await screen.frame()).includes('Resume with options'), shown);
    await screen.destroy();
  }
});

test('the commands of a session of no project are its own, in a view of its own', async () => {
  const sessions = [
    { sessionId: 's1', projectPath: '/w', projectId: null, name: 'Loose' },
    { sessionId: 's2', projectPath: '/w', projectId: null, name: 'Other' },
  ];
  const link = createFakeLink({ 'get-projects': [{ folder: 'f', projectPath: '/w', sessions }], 'get-session-states': [], 'get-command-catalog': null, 'get-command-catalog-clis': [] });
  const screen = await renderView(viewIn(VIEWS, 'sessions.commands'), { sessionId: 's2' }, link, size);
  assert.deepEqual(link.callsOf('get-command-catalog'), [['s2', { runtime: 'claude' }]]);
  await screen.destroy();
  const unsaved = await renderView(viewIn(VIEWS, 'sessions.commands'), { sessionId: 'new' }, link, size);
  assert.match(await unsaved.frame(), /once the session has saved a message/);
});
