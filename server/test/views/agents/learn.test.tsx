// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Learn: what is asked is prepared and shown, goes only after a yes, and its answer is looked at before it is kept.
import type { AgentLearnPreview, AgentLearnResult } from '@axiboard/shared/remote/dto-agents-learn';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unsavedOf } from '../../../src/ui/unsaved';
import type { Rendered } from '../../support/render-view';
import { answer, notice, titleOfDialog } from '../screen';
import { at } from '../support/pick';
import { engine, open, project as projectOf, row, store } from './fixtures';

const preview = (over: Partial<AgentLearnPreview> = {}): AgentLearnPreview => ({ jobId: 'j1', cli: 'claude', clis: ['claude', 'codex'], account: 'your Claude login', provider: 'Anthropic', text: 'Write an agent that reads.', characters: 26, tokens: 7, masked: 0, ...over });

const answers = (over: Record<string, unknown> = {}) => ({
  'prepare-agent-learn': preview(),
  'send-agent-learn': { kind: 'questions', questions: ['Which folders?'] },
  'cancel-agent-learn': { ok: true },
  'apply-agent-learn': { ok: true, profileId: 'made' },
  ...over,
});

const computer = { 'get-agent-profiles': [row(), row({ id: 'a2', name: 'Other' })], 'get-agent-sessions': { rows: [], total: 0 }, 'create-agent-profile': { id: 'new' }, 'save-agent-skill': {} };

async function learn(focusOn: Record<string, string>, over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const link = engine({ ...computer, ...extra }, answers(over));
  const screen = await open('agents.learn', { focusOn }, link);
  return { link, screen };
}

const prepared = (link: ReturnType<typeof engine>, index = -1) => at(link.callsOf('prepare-agent-learn'), index)[0];

async function send(screen: Rendered): Promise<void> {
  await screen.press('s');
  await answer(screen, true);
}

/** Describes an agent and stops at the text that would be sent. */
async function described(over: Record<string, unknown> = {}) {
  const made = await learn({ mode: 'describe' }, over);
  await made.screen.type('Reads changes');
  await made.screen.press('ctrl+s');
  return made;
}

test('a description asks for questions first, showing the CLI, the account and the text before it is sent', async () => {
  const { screen, link } = await learn({ mode: 'describe' });
  assert.match(await screen.frame(), /Describe an agent/);
  assert.match(await screen.frame(), /You see the text before it is sent\./);
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'What should the agent do?');
  await screen.type('Reads changes');
  await screen.press('ctrl+s');
  assert.deepEqual(prepared(link), { kind: 'questions', description: 'Reads changes' });
  const frame = await screen.frame();
  assert.match(frame, /Asked to: Claude Code/);
  assert.match(frame, /With your Claude login\. The text goes to Anthropic\./);
  assert.match(frame, /26 characters, about 7 tokens\./);
  assert.match(frame, /Write an agent that reads\./);
  await screen.press('s');
  assert.equal(titleOfDialog(screen), 'Send this to Anthropic?');
  await answer(screen, false);
  assert.equal(link.callsOf('send-agent-learn').length, 0);
});

test('another CLI prepares the question again', async () => {
  const { screen, link } = await described();
  for (const picked of [null, 'claude', 'codex']) {
    await screen.press('c');
    await answer(screen, picked);
  }
  assert.equal(link.callsOf('prepare-agent-learn').length, 2);
  assert.deepEqual(prepared(link), { kind: 'questions', description: 'Reads changes', cli: 'codex' });
  assert.deepEqual(link.callsOf('cancel-agent-learn'), [['j1']]);
  const alone = await described({ 'prepare-agent-learn': preview({ clis: ['claude'] }) });
  assert.ok(!alone.screen.hints().some((hint) => hint.label === 'another CLI'));
});

test('the answers to its questions make a draft, which is corrected and created', async () => {
  const draft: AgentLearnResult = { kind: 'draft', name: 'Reader', role: 'Reads', instructions: 'Read.' };
  const { screen, link } = await described();
  await send(screen);
  assert.match(await screen.frame(), /Which folders\?/);
  await screen.type('src');
  link.answer('send-agent-learn', draft);
  await screen.press('ctrl+s');
  assert.deepEqual(prepared(link), { kind: 'draft', description: 'Reads changes', answers: [{ question: 'Which folders?', answer: 'src' }] });
  await send(screen);
  await screen.press('tab');
  await screen.type(' all');
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), ['what you changed in this answer']);
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('create-agent-profile'), [[{ name: 'Reader', role: 'Reads all', instructions: 'Read.' }]]);
  assert.deepEqual(screen.place(), { viewId: 'agents.page', target: { focusOn: { id: 'new', tab: 'settings' } } });
});

test('an answer on screen is not lost by leaving the page', async () => {
  const { screen } = await described({ 'send-agent-learn': { kind: 'draft', name: 'Reader', role: 'Reads', instructions: 'Read.' } });
  await send(screen);
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), ['the answer on screen']);
  await screen.run(() => screen.hosts.navigation.navigation.open('agents.list', {}));
  assert.equal(titleOfDialog(screen), 'Leave without saving?');
  await answer(screen, false);
  assert.equal(screen.place().viewId, 'agents.learn');
});

test('a description and an answer keep to the limits of the desktop fields', async () => {
  const long = await learn({ mode: 'describe' });
  await long.screen.paste('x'.repeat(4001));
  await long.screen.press('ctrl+s');
  assert.equal(notice(long.screen), 'At most 4000 characters.');
  assert.equal(long.link.callsOf('prepare-agent-learn').length, 0);
  const asked = await described();
  await send(asked.screen);
  await asked.screen.paste('x'.repeat(1001));
  await asked.screen.press('ctrl+s');
  assert.equal(notice(asked.screen), 'An answer has at most 1000 characters.');
  assert.equal(asked.link.callsOf('prepare-agent-learn').length, 1);
});

test('a draft with no name is not created', async () => {
  const { screen, link } = await described({ 'send-agent-learn': { kind: 'draft', name: '', role: '', instructions: '' } });
  await send(screen);
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'Give it a name.');
  assert.equal(link.callsOf('create-agent-profile').length, 0);
});

test('a question that is refused, before or when it is sent, goes back to what is asked with why', async () => {
  const unread = await described({ 'prepare-agent-learn': { error: 'Nothing to send' } });
  assert.match(await unread.screen.frame(), /Nothing to send/);
  const unsent = await described({ 'send-agent-learn': { error: 'No answer' } });
  await send(unsent.screen);
  assert.match(await unsent.screen.frame(), /No answer/);
  assert.match(await unsent.screen.frame(), /What should the agent do\?/);
});

test('escape stops a question that is being read, and it is forgotten when it arrives', async () => {
  const held: ((value: unknown) => void)[] = [];
  const slow = () => new Promise((done) => held.push(done));
  const { screen, link } = await described({ 'prepare-agent-learn': slow });
  assert.match(await screen.frame(), /Reading what would be sent…/);
  await screen.press('escape');
  await screen.run(() => held[0]?.(preview()));
  assert.deepEqual(link.callsOf('cancel-agent-learn'), [['j1']]);
  await screen.press('ctrl+s');
  await screen.press('escape');
  await screen.run(() => held[1]?.({ error: 'late' }));
  assert.equal(link.callsOf('cancel-agent-learn').length, 1);
});

test('escape cancels a question that waits for its answer, which is then dropped', async () => {
  const held: ((value: unknown) => void)[] = [];
  const slow = () => new Promise((done) => held.push(done));
  const cancel = () => {
    throw new Error('already gone');
  };
  const { screen } = await described({ 'send-agent-learn': slow, 'cancel-agent-learn': cancel });
  await send(screen);
  assert.match(await screen.frame(), /Waiting for the answer…/);
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), ['the question that waits for its answer']);
  await screen.press('escape');
  await screen.run(() => held[0]?.({ kind: 'questions', questions: ['Late?'] }));
  assert.ok(!(await screen.frame()).includes('Late?'));
  await screen.press('ctrl+s');
  await screen.press('escape');
});

test('from a session: the session named, the agent and what to draft are picked', async () => {
  const skill: AgentLearnResult = { kind: 'skill', profileId: 'a2', draft: { name: 'release-notes', description: 'When released', body: 'List.' }, warnings: ['It runs a command'] };
  const { screen, link } = await learn({ mode: 'session', sessionId: 's9', profileId: 'a2' }, { 'send-agent-learn': skill });
  assert.match(await screen.frame(), /For the agent/);
  assert.match(await screen.frame(), /‹ Other ›/);
  await screen.press('down', 'right', 'ctrl+s');
  assert.deepEqual(prepared(link), { kind: 'skill', sessionId: 's9', profileId: 'a2' });
  await send(screen);
  assert.match(await screen.frame(), /Look at these before approving: It runs a command/);
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('save-agent-skill'), [['a2', { name: 'release-notes', description: 'When released', body: 'List.' }]]);
  assert.equal(notice(screen), 'Skill saved');
});

test('a skill that cannot be saved as it is says why', async () => {
  const skill: AgentLearnResult = { kind: 'skill', profileId: 'a1', draft: { name: 'Bad Name', description: '', body: '' }, warnings: [] };
  const { screen, link } = await learn({ mode: 'session', sessionId: 's9', what: 'skill' }, { 'send-agent-learn': skill });
  await screen.press('ctrl+s');
  await send(screen);
  await screen.type('x');
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), ['what you changed in this answer']);
  await screen.press('ctrl+s');
  assert.match(notice(screen) ?? '', /kebab-case/);
  assert.equal(link.callsOf('save-agent-skill').length, 0);
  await screen.press('escape');
});

const projects = store(undefined, [
  {
    folder: 'f',
    projectPath: '/w',
    sessions: [
      { sessionId: 's7', projectPath: '/w', name: 'Fix the cart' },
      { sessionId: 't1', projectPath: '/w', type: 'terminal' },
    ],
  },
]);

test('with no session named, those of the agent come first, then the others, but for plain terminals', async () => {
  const ran = { sessionId: 's1', title: '', cli: 'claude', model: '', revision: 1, how: 'started', fromSessionId: null, projectId: null, startedAt: new Date().toISOString(), running: false, attention: false };
  const { screen, link } = await learn({ mode: 'session' }, projects, { 'get-agent-sessions': { rows: [ran], total: 1 } });
  assert.match(await screen.frame(), /‹ New session ›/);
  await screen.press('right');
  assert.match(await screen.frame(), /‹ Fix the cart ›/);
  await screen.press('ctrl+s');
  assert.deepEqual(prepared(link), { kind: 'session', sessionId: 's7', profileId: 'a1' });
});

test('a session picked of one agent is let go with another agent', async () => {
  const ran = (sessionId: string, title: string) => ({ sessionId, title, cli: 'claude', model: '', revision: 1, how: 'started', fromSessionId: null, projectId: null, startedAt: new Date().toISOString(), running: false, attention: false });
  const own = (id: string) => (id === 'a1' ? { rows: [ran('s1', 'First'), ran('s2', 'Second')], total: 2 } : { rows: [ran('s3', 'Third')], total: 1 });
  const { screen, link } = await learn({ mode: 'session' }, {}, { 'get-agent-sessions': own });
  await screen.press('right');
  assert.match(await screen.frame(), /‹ Second ›/);
  await screen.press('down', 'right');
  assert.match(await screen.frame(), /‹ Third ›/);
  await screen.press('ctrl+s');
  assert.deepEqual(prepared(link), { kind: 'session', sessionId: 's3', profileId: 'a2' });
});

test('with no session at all there is nothing to learn from', async () => {
  const { screen, link } = await learn({ mode: 'session' });
  await screen.press('down', 'right', 'ctrl+s');
  assert.equal(notice(screen), 'There is no session to learn from.');
  assert.equal(link.callsOf('prepare-agent-learn').length, 0);
});

test('what was kept as proposals is listed, each leading to its tab', async () => {
  const items = [
    { type: 'memory', title: 'Tests take long', quote: 'it took long' },
    { type: 'skill', title: 'release-notes', quote: 'write the notes' },
  ];
  const { screen } = await learn({ mode: 'session', sessionId: 's9' }, { 'send-agent-learn': { kind: 'proposals', profileId: 'a1', items, skipped: 2 } });
  await screen.press('ctrl+s');
  await send(screen);
  const frame = await screen.frame();
  assert.match(frame, /These wait for your yes/);
  assert.match(frame, /2 left out/);
  assert.match(frame, /Skill: release-notes/);
  await screen.press('return');
  assert.deepEqual(screen.place().target, { focusOn: { id: 'a1', tab: 'memory' } });
  await screen.press('down', 'return');
  assert.deepEqual(screen.place().target, { focusOn: { id: 'a1', tab: 'skills' } });
});

test('nothing new to keep is said', async () => {
  const { screen } = await learn({ mode: 'session', sessionId: 's9' }, { 'send-agent-learn': { kind: 'proposals', profileId: 'a1', items: [], skipped: 0 } });
  await screen.press('ctrl+s');
  await send(screen);
  assert.match(await screen.frame(), /Nothing new to keep was found\./);
});

test('the lessons of a finished phase go to the agent picked', async () => {
  const { screen, link } = await learn({ mode: 'lessons', projectId: 'p1', phaseId: 'ph1', phaseTitle: 'Set up' });
  assert.match(await screen.frame(), /The phase “Set up”/);
  await screen.press('right', 'ctrl+s');
  assert.deepEqual(prepared(link), { kind: 'lessons', projectId: 'p1', phaseId: 'ph1', profileId: 'a2' });
});

test('with no agent of its own there is none to learn for', async () => {
  const { screen } = await learn({ mode: 'lessons' }, {}, { 'get-agent-profiles': [row({ status: 'archived' })] });
  assert.match(await screen.frame(), /Create an agent in the Agents tab first\./);
});

const project: AgentLearnResult = {
  kind: 'project',
  name: 'Shop keeper',
  role: 'Looks after the shop',
  instructions: 'Keep the shop.',
  commands: [{ command: 'npm test', purpose: 'runs the tests', source: 'package.json' }],
  memories: [{ text: 'The cart is slow', kind: 'fact', source: 'a commit' }],
};

async function fromProject(over: Record<string, unknown> = {}) {
  const made = await learn({ mode: 'project' }, { 'send-agent-learn': project, ...over });
  await made.screen.press('ctrl+s');
  await send(made.screen);
  return made;
}

test('an agent from a project is created with what was ticked', async () => {
  const { screen, link } = await fromProject();
  assert.deepEqual(prepared(link), { kind: 'project', projectId: 'p1' });
  const frame = await screen.frame();
  assert.match(frame, /Command: npm test — runs the tests/);
  assert.match(frame, /from package\.json/);
  await screen.press('ctrl+o');
  assert.match(await screen.frame(), /Keep the shop\./);
  await screen.press('escape', 'tab', 'tab', 'space');
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('apply-agent-learn'), [['j1', { kind: 'create', name: 'Shop keeper', role: 'Looks after the shop', commands: [0], memories: [] }]]);
  assert.deepEqual(screen.place(), { viewId: 'agents.page', target: { focusOn: { id: 'made', tab: 'overview' } } });
});

test('escape on an answer asks before it is lost, and on what is not sent yet leaves the page as it is', async () => {
  const draft: AgentLearnResult = { kind: 'draft', name: 'Reader', role: 'Reads', instructions: 'Read.' };
  const questions = await described();
  await send(questions.screen);
  await questions.screen.type('src');
  const drafted = await described({ 'send-agent-learn': draft });
  await send(drafted.screen);
  for (const made of [questions, drafted, await fromProject()]) {
    // With a page to go back to.
    await made.screen.run(() => made.screen.hosts.navigation.places.set(({ top }) => ({ top, under: [{ viewId: 'agents.list', target: {} }] })));
    await made.screen.press('escape');
    assert.equal(titleOfDialog(made.screen), 'Leave without saving?');
    await answer(made.screen, false);
    assert.equal(made.screen.place().viewId, 'agents.learn');
  }
  const blank = await learn({ mode: 'describe' });
  await blank.screen.press('escape');
  assert.equal(titleOfDialog(blank.screen), undefined);
  assert.equal(blank.link.callsOf('prepare-agent-learn').length, 0);
});

test('a refused creation is said and stays, and one with no name is not asked', async () => {
  const refused = await fromProject({ 'apply-agent-learn': { error: 'Taken' } });
  await refused.screen.press('ctrl+s');
  assert.match(await refused.screen.frame(), /Taken/);
  assert.equal(refused.screen.place().viewId, 'agents.learn');
  const nameless = await fromProject({ 'send-agent-learn': { ...project, name: '' } });
  await nameless.screen.press('ctrl+s');
  assert.equal(notice(nameless.screen), 'Give it a name.');
  assert.equal(nameless.link.callsOf('apply-agent-learn').length, 0);
});

test('the project the view was opened for is chosen, and another can be picked', async () => {
  const two = store([projectOf(), projectOf({ id: 'p2', name: 'Second' })]);
  const { screen, link } = await learn({ mode: 'project', projectId: 'p2' }, two);
  assert.match(await screen.frame(), /‹ Second ›/);
  await screen.press('right', 'ctrl+s');
  assert.deepEqual(prepared(link), { kind: 'project', projectId: 'p1' });
});

test('with no project there is none to read', async () => {
  const { screen } = await learn({ mode: 'project' }, store([]));
  assert.match(await screen.frame(), /Add a project first/);
});

const changes = [
  {
    type: 'merge',
    before: [
      { id: 'm1', text: 'Tests are slow' },
      { id: 'm2', text: 'The tests take long' },
    ],
    text: 'The tests take long',
    reason: 'The same twice',
  },
  { type: 'remove', before: [{ id: 'm3', text: 'Old fact' }], text: '', reason: 'No longer so' },
];

async function tidy(list: unknown[] = changes, over: Record<string, unknown> = {}) {
  const made = await learn({ mode: 'tidy', profileId: 'a1' }, { 'send-agent-learn': { kind: 'tidy', profileId: 'a1', changes: list }, ...over });
  await made.screen.press('return');
  await send(made.screen);
  return made;
}

test('a tidier memory is accepted one change at a time, each after a yes, or skipped', async () => {
  const { screen, link } = await tidy();
  assert.deepEqual(prepared(link), { kind: 'tidy', profileId: 'a1' });
  const frame = await screen.frame();
  assert.match(frame, /Change 1 of 2: merge\. The same twice/);
  assert.match(frame, /- Tests are slow/);
  assert.match(frame, /\+ The tests take long/);
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), ['the changes still to look at']);
  await screen.press('a');
  assert.equal(titleOfDialog(screen), 'Merge these entries?');
  await answer(screen, false);
  await screen.press('a');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('apply-agent-learn'), [['j1', { kind: 'change', index: 0 }]]);
  assert.match(await screen.frame(), /Change 2 of 2: remove\./);
  await screen.press('a');
  assert.equal(titleOfDialog(screen), 'Remove these entries?');
  await answer(screen, false);
  await screen.press('s');
  assert.match(await screen.frame(), /No change is left to look at\./);
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), []);
});

test('a refused change stays on screen, and a memory with nothing to tidy says so', async () => {
  const refused = await tidy(changes, { 'apply-agent-learn': { error: 'Changed meanwhile' } });
  await refused.screen.press('a');
  await answer(refused.screen, true);
  assert.match(await refused.screen.frame(), /Changed meanwhile/);
  assert.match(await refused.screen.frame(), /Change 1 of 2/);
  const none = await tidy([]);
  assert.match(await none.screen.frame(), /Nothing to tidy was found\./);
});

test('opened with no mode it is the description', async () => {
  const link = engine(computer, answers());
  const screen = await open('agents.learn', {}, link);
  assert.match(await screen.frame(), /Describe an agent/);
});
