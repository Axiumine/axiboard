// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask an agent: nothing is sent before the user saw it as it goes, with the secrets masked by the computer, and the
// session starts read-only and without the reading of the session it was asked from.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { destinationNote, maskedNote } from '../../../src/views/agents/ask';
import { notice, answer, titleOfDialog } from '../screen';
import { at } from '../support/pick';
import { engine, open, project, row, store, type Computer } from './fixtures';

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
  await screen.press('tab');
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
  await screen.press('tab');
  await screen.type('Why?');
  await screen.press('tab', 'tab', 'space', 'ctrl+s');
  assert.match(await screen.frame(), /It may change files\./);
  await screen.press('escape');
  assert.match(await screen.frame(), /Your question/);
  assert.equal(link.callsOf('launch-session').length, 0);
  await screen.press('ctrl+s', 'ctrl+s');
  assert.equal(fieldsOf(at(link.callsOf('prepare-agent-ask'), 0)[0])['readOnly'], false);
  assert.equal(link.callsOf('launch-session').length, 1);
});

test('an agent asked for that cannot be asked is not replaced by another one', async () => {
  const { screen, link } = await view({ agent: 'a3' });
  await screen.press('tab');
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
  await screen.press('right', 'tab');
  await screen.type('Why?');
  link.answer('get-agent-profiles', [row()]);
  await screen.run(() => link.emit('agent-profiles-changed'));
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'That agent was deleted. Choose another one.');
  assert.equal(link.callsOf('preview-agent-ask').length, 0);
});

test('without a session the place is picked, or another folder typed', async () => {
  const { screen, link } = await view({}, {}, store([project()]));
  await screen.press('tab');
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
  await screen.press('tab');
  await screen.type('Why?');
  await screen.press('ctrl+s', 'return');
  assert.equal(fieldsOf(at(link.callsOf('prepare-agent-ask'), 0)[0])['fromSessionId'], 'archived');
  assert.equal(fieldsOf(at(link.callsOf('launch-session'), 0)[0])['projectPath'], '/work/fernwood');
});

test('a session in no project is asked from its folder', async () => {
  const bare = { sessionId: 's2', projectPath: '/w', runtime: 'claude' };
  const { screen, link } = await view({ from: 's2' }, {}, store([], [{ folder: 'f', projectPath: '/w', sessions: [bare] }]));
  await screen.press('tab');
  await screen.type('Why?');
  await screen.press('ctrl+s', 'return');
  const spec = fieldsOf(at(link.callsOf('launch-session'), 0)[0]);
  assert.equal(spec['projectPath'], '/w');
  assert.ok(!('trackId' in spec) && !('projectId' in spec));
});

test('what stops the start is said, and nothing is prepared', async () => {
  const stop = { ok: false, cli: 'claude', account: '', billing: 'unknown', problems: [{ level: 'stop', code: 'x', text: 'Not signed in.' }], notes: [] };
  const { screen, link } = await view({ from: 's9' }, { 'check-agent-start': stop });
  await screen.press('tab');
  await screen.type('Why?');
  await screen.press('ctrl+s', 'return');
  assert.equal(notice(screen), 'Not signed in.');
  assert.equal(link.callsOf('prepare-agent-ask').length, 0);
});

test('a warning is asked about before the start, and a refusal of the preview or of the launch is said', async () => {
  const warn = { ok: true, cli: 'claude', account: '', billing: 'usage', problems: [{ level: 'warn', code: 'x', text: 'Billed by use.' }], notes: [] };
  const { screen, link } = await view({ from: 's9' }, { 'check-agent-start': warn }, { 'launch-session': { error: 'No terminal' } });
  await screen.press('tab');
  await screen.type('Why?');
  await screen.press('ctrl+s', 'return');
  assert.equal(titleOfDialog(screen), 'Start anyway?');
  await answer(screen, false);
  assert.equal(link.callsOf('launch-session').length, 0);
  await screen.press('return');
  await answer(screen, true);
  assert.equal(notice(screen), 'No terminal');
  const refused = await view({ from: 's9' }, { 'preview-agent-ask': { error: 'Too long' } });
  await refused.screen.press('tab');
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

test('escape on the form leaves the view', async () => {
  const { screen } = await view({ from: 's9' });
  await screen.press('escape');
  assert.equal(screen.hosts.navigation.places.get().top.viewId, 'agents.ask');
});

test('the notes say where the text goes and what was masked', () => {
  const to = { profileId: 'a', from: null, question: '', text: '', masked: 0, provider: 'Anthropic', fromProvider: null };
  assert.equal(destinationNote(to), 'The text goes to Anthropic.');
  assert.equal(destinationNote({ ...to, fromProvider: 'Anthropic' }), 'The text goes to Anthropic, which this session already uses.');
  assert.equal(destinationNote({ ...to, fromProvider: 'OpenAI' }), 'The text goes to Anthropic: this session uses OpenAI.');
  assert.match(maskedNote(0), /No secret was found/);
  assert.equal(maskedNote(1), '1 secret was masked.');
});

test('opened from the palette, with no session and no text, it takes the first agent', async () => {
  const link = engine(computer(), answers());
  const screen = await open('agents.ask', {}, link);
  assert.match(await screen.frame(), /‹ Reviewer ›/);
  assert.equal(link.callsOf('preview-agent-ask').length, 0);
});
