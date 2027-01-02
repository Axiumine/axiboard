// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask an agent: nothing is sent before the user saw it as it goes, with the secrets masked by the computer, and the
// session starts read-only; it reads the session it was asked from only where the user leaves that on.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { layoutsIn } from '../../../src/ui/pane-layouts';
import { notice, answer, titleOfDialog } from '../screen';
import { at } from '../support/pick';
import { action, engine, open, project, row, store, type Computer } from './fixtures';

// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- a made-up value that must be masked, not a credential
const SECRET = 'tok-0123456789';
const mask = (text: string): string => text.replaceAll(SECRET, '[masked]'); // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- the same made-up value

const preview = (request: unknown) => {
  const selection = String(fieldsOf(request)['selection']);
  return { selection: mask(selection), masked: selection.split(SECRET).length - 1, provider: 'Anthropic', fromProvider: null, fromTitle: '', canRead: false };
};
const ready = (request: unknown) => ({ options: { agentProfileId: 'a1', runtime: 'claude', initialPrompt: `Q: ${String(fieldsOf(request)['question'])}`, agentReadOnly: fieldsOf(request)['readOnly'] }, masked: 0, provider: 'Anthropic', fileUsed: false });

const computer = (over: Computer = {}): Computer => ({
  'get-agent-profiles': [row(), row({ id: 'a2', name: 'Second', role: '' }), row({ id: 'a3', name: 'Waiting', approved: false })],
  'preview-agent-ask': preview,
  'prepare-agent-ask': ready,
  'check-agent-start': { ok: true, cli: 'claude', account: '', billing: 'subscription', problems: [], notes: [] },
  'get-effective-settings': {},
  ...over,
});

const session = { sessionId: 's9', projectPath: '/work/fernwood/api', projectId: 'p1', trackId: 't1', name: 'Fix', runtime: 'claude' };
const answers = () => ({ ...store([project()], [{ folder: 'f', projectPath: session.projectPath, sessions: [session] }]), 'launch-session': { sessionId: 'n1' } });

async function view(focusOn: Record<string, string>, over: Computer = {}, more: Record<string, unknown> = {}) {
  const link = engine(computer(over), { ...answers(), ...more });
  const screen = await open('agents.ask', { focusOn }, link);
  return { link, screen };
}

test('a secret never leaves in the question or in the quoted text, and the session it starts is read-only', async () => {
  const { screen, link } = await view({ from: 's9', text: `key=${SECRET}` });
  assert.match(await screen.frame(), /Selected text, you can edit it/);
  await screen.press('tab', 'tab');
  await screen.type(`is ${SECRET} fine`);
  await screen.press('ctrl+s');
  const frame = await screen.frame();
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- the same made-up value
  assert.ok(!frame.includes(SECRET), 'what is shown is what goes');
  assert.match(frame, /2 secrets were masked\./);
  assert.match(frame, /Question: is \[masked] fine/);
  assert.match(frame, /key=\[masked]/);
  assert.match(frame, /It starts read-only\./);
  assert.equal(link.callsOf('launch-session').length, 0);
  await screen.press('return');
  const sent = fieldsOf(at(link.callsOf('prepare-agent-ask'), 0)[0]);
  assert.deepEqual(sent, { profileId: 'a1', question: 'is [masked] fine', selection: 'key=[masked]', fromSessionId: 's9', projectId: 'p1', mayRead: false, readOnly: true });
  const spec = fieldsOf(at(link.callsOf('launch-session'), 0)[0]);
  assert.equal(spec['projectPath'], '/work/fernwood/api');
  assert.equal(spec['trackId'], 't1');
  assert.equal(spec['runtime'], 'claude');
  assert.equal(fieldsOf(spec['options'])['worktree'], false);
  assert.ok(!JSON.stringify(spec).includes(SECRET));
  assert.equal(screen.place().viewId, 'terminal.live');
});

test('escape goes back to the form with nothing sent, and without read-only it says it may change files', async () => {
  const { screen, link } = await view({ from: 's9' });
  await screen.press('tab', 'tab');
  await screen.type('Why?');
  await screen.press('tab', 'tab', 'space', 'ctrl+s');
  const words = (await screen.frame()).replaceAll(/\s+/g, ' ');
  assert.match(words, /It may change files\. Permissions: Claude Code's own setting\./);
  assert.doesNotMatch(words, /question of permission/);
  assert.deepEqual(link.callsOf('get-effective-settings').at(-1), ['/work/fernwood/api']);
  await screen.press('escape');
  assert.match(await screen.frame(), /Your question/);
  assert.equal(link.callsOf('launch-session').length, 0);
  await screen.press('ctrl+s', 'ctrl+s');
  assert.equal(fieldsOf(at(link.callsOf('prepare-agent-ask'), 0)[0])['readOnly'], false);
  assert.equal(link.callsOf('launch-session').length, 1);
});

test('an agent asked for that cannot be asked is not replaced by another one', async () => {
  const { screen, link } = await view({ agent: 'a3' });
  await screen.press('tab', 'tab');
  await screen.type('Why?');
  await screen.press('ctrl+s');
  assert.match(notice(screen) ?? '', /Waiting waits for your approval/);
  assert.equal(link.callsOf('preview-agent-ask').length, 0);
  const none = await view({ agent: '' });
  await none.screen.press('ctrl+s');
  assert.equal(notice(none.screen), 'Write your question.');
});

test('an agent that was deleted cannot be asked, whether the view asked for it or the user picked it', async () => {
  const opened = await view({ agent: 'zz' });
  await opened.screen.press('ctrl+s');
  assert.equal(notice(opened.screen), 'That agent was deleted. Choose another one.');
  const { screen, link } = await view({});
  await screen.press('right', 'tab', 'tab');
  await screen.type('Why?');
  link.answer('get-agent-profiles', [row()]);
  await screen.run(() => link.emit('agent-profiles-changed'));
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'That agent was deleted. Choose another one.');
  assert.equal(link.callsOf('preview-agent-ask').length, 0);
});

test('without a session the place is picked, or another folder typed', async () => {
  const { screen, link } = await view({}, {}, store([project()]));
  await screen.press('tab', 'tab');
  await screen.type('Why?');
  await screen.press('tab', 'tab');
  for (let step = 0; step < 4 && !(await screen.frame()).includes('/path/to/folder'); step += 1) await screen.press('right');
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'Choose a folder');
  await screen.press('tab');
  await screen.type('/tmp/lantern-infra');
  await screen.press('ctrl+s', 'return');
  const spec = fieldsOf(at(link.callsOf('launch-session'), 0)[0]);
  assert.equal(spec['projectPath'], '/tmp/lantern-infra');
  assert.ok(!('projectId' in spec));
  assert.equal(fieldsOf(at(link.callsOf('prepare-agent-ask'), 0)[0])['projectId'], null);
});

test('a question from a session that is archived, so not in the lists, asks for the folder', async () => {
  const { screen, link } = await view({ from: 'archived', agent: 'a2' }, {}, store([project()]));
  assert.match(await screen.frame(), /Where/);
  await screen.press('tab', 'tab');
  await screen.type('Why?');
  await screen.press('ctrl+s', 'return');
  assert.equal(fieldsOf(at(link.callsOf('prepare-agent-ask'), 0)[0])['fromSessionId'], 'archived');
  assert.equal(fieldsOf(at(link.callsOf('launch-session'), 0)[0])['projectPath'], '/work/fernwood');
});

test('a session in no project is asked from its folder', async () => {
  const bare = { sessionId: 's2', projectPath: '/w', runtime: 'claude' };
  const { screen, link } = await view({ from: 's2' }, {}, store([], [{ folder: 'f', projectPath: '/w', sessions: [bare] }]));
  await screen.press('tab', 'tab');
  await screen.type('Why?');
  await screen.press('ctrl+s', 'return');
  const spec = fieldsOf(at(link.callsOf('launch-session'), 0)[0]);
  assert.equal(spec['projectPath'], '/w');
  assert.ok(!('trackId' in spec) && !('projectId' in spec));
});

test('what stops the start is said, and nothing is prepared', async () => {
  const stop = { ok: false, cli: 'claude', account: '', billing: 'unknown', problems: [{ level: 'stop', code: 'x', text: 'Not signed in.' }], notes: [] };
  const { screen, link } = await view({ from: 's9' }, { 'check-agent-start': stop });
  await screen.press('tab', 'tab');
  await screen.type('Why?');
  await screen.press('ctrl+s', 'return');
  assert.equal(notice(screen), 'Not signed in.');
  assert.equal(link.callsOf('prepare-agent-ask').length, 0);
});

test('a warning is asked about before the start, and a refusal of the preview or of the launch is said', async () => {
  const warn = { ok: true, cli: 'claude', account: '', billing: 'usage', problems: [{ level: 'warn', code: 'x', text: 'Billed by use.' }], notes: [] };
  const { screen, link } = await view({ from: 's9' }, { 'check-agent-start': warn }, { 'launch-session': { error: 'No terminal' } });
  await screen.press('tab', 'tab');
  await screen.type('Why?');
  await screen.press('ctrl+s', 'return');
  assert.equal(titleOfDialog(screen), 'Start anyway?');
  await answer(screen, false);
  assert.equal(link.callsOf('launch-session').length, 0);
  await screen.press('return');
  await answer(screen, true);
  assert.equal(notice(screen), 'No terminal');
  const refused = await view({ from: 's9' }, { 'preview-agent-ask': { error: 'Too long' } });
  await refused.screen.press('tab', 'tab');
  await refused.screen.type('Why?');
  await refused.screen.press('ctrl+s');
  assert.equal(notice(refused.screen), 'Too long');
  assert.match(await refused.screen.frame(), /Your question/);
});

test('with no agent to ask, or while the lists load, the view says so', async () => {
  const none = await view({}, { 'get-agent-profiles': [row({ approved: false }), row({ id: 'b', status: 'archived' })] });
  assert.match(await none.screen.frame(), /No agent can be asked yet/);
  const loading = await view({}, {}, { 'get-projects': () => new Promise(() => undefined) });
  assert.match(await loading.screen.frame(), /Loading/);
});

test('a start that gives no first message leaves the name of the session to the computer', async () => {
  const { screen, link } = await view({ from: 's9', question: 'Why?' }, { 'prepare-agent-ask': { options: { agentProfileId: 'a1', runtime: 'claude' }, masked: 0, provider: 'Anthropic', fileUsed: false } });
  await screen.press('ctrl+s');
  await screen.press('return');
  const { options } = fieldsOf(at(link.callsOf('launch-session'), 0)[0]);
  assert.equal(fieldsOf(options)['sessionName'], undefined);
  assert.equal(fieldsOf(options)['worktreeName'], '');
});

test('escape on the form leaves the view', async () => {
  const { screen } = await view({ from: 's9' });
  await screen.press('escape');
  assert.equal(screen.hosts.navigation.places.get().top.viewId, 'agents.ask');
});

test('opened from the palette, with no session and no text, it takes the first agent', async () => {
  const link = engine(computer(), answers());
  const screen = await open('agents.ask', {}, link);
  assert.match(await screen.frame(), /‹ Reviewer ›/);
  assert.equal(link.callsOf('preview-agent-ask').length, 0);
});

const readable = (request: unknown) => ({ ...preview(request), fromTitle: 'Fix the login', canRead: true, fromProvider: 'OpenAI' });
const running = { 'get-session-states': [{ sessionId: 's9' }] };

/** The options of the session that was started. */
const startedWith = (link: Awaited<ReturnType<typeof view>>['link']) => fieldsOf(fieldsOf(at(link.callsOf('launch-session'), 0)[0])['options']);

test('it can read the session asked from, unless that is turned off, and opens in a split of it', async () => {
  const { screen, link } = await view({ from: 's9' }, { 'preview-agent-ask': readable }, running);
  const frame = await screen.frame();
  assert.match(frame, /About this session: Fix the login/);
  assert.match(frame, /It can read this session/);
  assert.match(frame, /‹ Open in a split ›/);
  await screen.press('tab', 'tab');
  await screen.type('Why?');
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /It can read this session: Fix the login/);
  assert.match(await screen.frame(), /this session uses OpenAI/);
  await screen.press('return');
  assert.equal(fieldsOf(at(link.callsOf('prepare-agent-ask'), 0)[0])['mayRead'], true);
  assert.equal(startedWith(link)['sessionName'], 'Q: Why?');
  const layouts = layoutsIn(screen.hosts.stores.preferences);
  assert.ok(layouts.layoutOf('s9'));
  assert.equal(layouts.layoutOf('n1')?.id, layouts.layoutOf('s9')?.id);
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 'n1' } });
});

test('with the reading off the agent gets the question alone, and "Open here" makes no split', async () => {
  const { screen, link } = await view({ from: 's9' }, { 'preview-agent-ask': readable }, running);
  await screen.press('tab', 'tab');
  await screen.type('Why?');
  await screen.press('tab', 'tab', 'space');
  assert.match(await screen.frame(), /The agent will not read it: it gets only your question\./);
  await screen.press('tab', 'tab', 'right', 'ctrl+s');
  assert.match(await screen.frame(), /About this session: Fix the login\. The agent will not read it/);
  await screen.press('return');
  assert.equal(fieldsOf(at(link.callsOf('prepare-agent-ask'), 0)[0])['mayRead'], false);
  assert.equal(layoutsIn(screen.hosts.stores.preferences).layoutOf('s9'), null);
});

const branch = { 'get-folder-git-status': { branch: 'main' } };
const own = [action({ name: 'Check it', prompt: 'Check {{branch}} of {{project}}' }), action({ id: 'x2', name: 'Start it', opens: 'session' })];

test('a ready question and an action of the agent write the question, which keeps its action while it is edited', async () => {
  const { screen, link } = await view({ from: 's9' }, { 'get-agent-actions': own }, branch);
  await screen.press('tab', 'right');
  assert.match(await screen.frame(), /‹ Check it ›[\s\S]*Check main of Fernwood Shop/);
  await screen.press('right');
  assert.match(await screen.frame(), /‹ Explain ›[\s\S]*Explain this in five lines\./);
  await screen.press('left');
  await screen.press('ctrl+s', 'return');
  const sent = fieldsOf(at(link.callsOf('prepare-agent-ask'), 0)[0]);
  assert.equal(sent['actionId'], 'x1');
  assert.equal(sent['question'], 'Check main of Fernwood Shop');
});

test('another agent has its own actions: the question stays, without the action', async () => {
  const { screen, link } = await view({ from: 's9' }, { 'get-agent-actions': own }, branch);
  await screen.press('tab', 'right', 'shift+tab', 'right');
  assert.match(await screen.frame(), /‹ Second ›[\s\S]*‹ Write your own ›[\s\S]*Check main of Fernwood Shop/);
  await screen.press('ctrl+s', 'return');
  const sent = fieldsOf(at(link.callsOf('prepare-agent-ask'), 0)[0]);
  assert.equal(sent['profileId'], 'a2');
  assert.ok(!('actionId' in sent));
});

test('the agents that worked on the same files come first, and say so; the account is named', async () => {
  const agents = [row({ claudeConfigDir: 'work' }), row({ id: 'a2', name: 'Second', claudeConfigDir: 'gone' }), row({ id: 'a3', name: 'Coder', cli: 'codex' })];
  const computer = { 'get-agent-profiles': agents };
  const more = { 'get-agent-experience': { a2: 2, a3: 1 }, 'get-claude-accounts': { accounts: [{ id: 'work', label: 'Work account' }] } };
  const { screen } = await view({ from: 's9' }, computer, more);
  // A folder that is no known account is named, not called Automatic.
  assert.match(await screen.frame(), /‹ Second \(2 sessions on these files\) ›[\s\S]*default model · gone/);
  await screen.press('right');
  assert.match(await screen.frame(), /‹ Coder \(1 session on these files\) ›[\s\S]*Codex/);
  await screen.press('right');
  assert.match(await screen.frame(), /‹ Reviewer ›[\s\S]*Work account/);
  const failed = await view({ from: 's9' }, computer, { 'get-agent-experience': { error: 'no index' } });
  assert.match(await failed.screen.frame(), /‹ Reviewer ›[\s\S]*default model · work/);
});

test('opened for an action, its question follows the branch and points at the text that is there', async () => {
  const actions = [action({ prompt: 'On {{branch}}: {{selection}}' })];
  const { screen } = await view({ from: 's9', action: 'x1', text: 'a(b)' }, { 'get-agent-actions': actions }, branch);
  assert.match(await screen.frame(), /‹ Check it ›[\s\S]*On main: the quoted text/);
});

test('a question written for it is there, as "Ask why" writes one', async () => {
  const { screen } = await view({ from: 's9', question: 'Why was main.ts changed this way?' });
  assert.match(await screen.frame(), /Why was main\.ts changed this way\?/);
});

test('an agent of another CLI says which login it runs on', async () => {
  const { screen } = await view({}, { 'get-agent-profiles': [row({ cli: 'codex' })] }, store([project()]));
  assert.match(await screen.frame(), /Codex · default model · Codex login/);
});

test('what was read before the yes starts the agent it was read for, though the agents changed order since', async () => {
  const { screen, link } = await view({ from: 's9' });
  await screen.press('tab', 'tab');
  await screen.type('Why?');
  await screen.press('ctrl+s');
  link.answer('get-agent-profiles', [row({ id: 'a2', name: 'Second' }), row()]);
  await screen.run(() => link.emit('agent-profiles-changed'));
  await screen.press('return');
  assert.equal(fieldsOf(at(link.callsOf('check-agent-start'), 0)[0])['profileId'], 'a1');
  assert.equal(fieldsOf(at(link.callsOf('prepare-agent-ask'), 0)[0])['profileId'], 'a1');
});

test('the agents are also picked from their list, which the form then shows', async () => {
  const { screen, link } = await view({ from: 's9' });
  await screen.press('right', 'ctrl+o');
  assert.equal(titleOfDialog(screen), 'Agent');
  await answer(screen, null);
  await screen.press('ctrl+o');
  await answer(screen, 'a1');
  assert.match(await screen.frame(), /‹ Reviewer ›/);
  await screen.press('tab', 'tab');
  await screen.type('Why?');
  await screen.press('ctrl+s', 'return');
  assert.equal(fieldsOf(at(link.callsOf('prepare-agent-ask'), 0)[0])['profileId'], 'a1');
  const alone = await view({}, { 'get-agent-profiles': [row()] }, store([project()]));
  assert.ok(!alone.screen.hints().some((hint) => hint.label === 'agents'));
});
