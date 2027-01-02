// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chat: its blocks, what is typed for an answer, the reading of the transcript and the view.
import { viewIn, wait } from './support/pick';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupTools } from '@axiboard/shared/chat/chat-groups';
import type { ChatItem } from '@axiboard/shared/chat/transcript';
import { VIEWS } from '../../src/views/sessions/index';
import type { ViewDefinition } from '../../src/ui/contract';
import { answerQuestions, approvePlan, askAnswer, changePlan } from '../../src/views/sessions/chat-answers';
import { blocksOf, findBlocks, openPrompt, toolDetails } from '../../src/views/sessions/chat-model';
import { createFakeLink } from '../support/fake-link';
import { renderView } from './support/screens';
import { fakeDialogs } from './support/fakes';

const view = (id: string): ViewDefinition => viewIn(VIEWS, id);

const options = [
  { label: 'Red', description: 'warm' },
  { label: 'Blue', description: '' },
];
/** A question as the model reads it, and as the tool is called with it. */
const question = { header: 'Color', text: 'Red or blue?', multiSelect: false, options };
const asked = { questions: [{ header: 'Color', question: 'Red or blue?', options }] };

type Tool = Extract<ChatItem, { kind: 'tool' }>;
const tool = (id: string, name: string, input: unknown, done: { result?: string; error?: boolean; lines?: number } = {}): Tool => ({ kind: 'tool', id, name, summary: id, input, ...done });

const items: ChatItem[] = [
  { kind: 'user', id: 'u1', text: 'Hello', images: [{ uri: 'u', mediaType: 'image/png' }] },
  {
    kind: 'user',
    id: 'u2',
    text: 'Two images',
    images: [
      { uri: 'u', mediaType: 'image/png' },
      { uri: 'v', mediaType: 'image/png' },
    ],
  },
  { kind: 'assistant', id: 'a1', text: '**Hi**' },
  { kind: 'command', id: 'c1', text: 'compact', output: 'done' },
  { kind: 'compact', id: 'k1', text: 'summary' },
  { kind: 'notice', id: 'n1', text: 'Task ended', detail: 'report' },
  { kind: 'thinking', id: 't1', text: 'hmm' },
  tool('r1', 'Read', { file_path: '/a' }, { result: 'x\ny', lines: 2 }),
  tool('b1', 'Bash', { command: 'ls' }, { result: 'out', error: true }),
  { kind: 'assistant', id: 'a2', text: 'Then' },
  tool('e1', 'Edit', { old_string: 'a', new_string: 'b' }, { result: 'ok' }),
  tool('w1', 'Write', { content: Array.from({ length: 90 }, (_, at) => `l${at}`).join('\n') }, { result: Array.from({ length: 90 }, (_, at) => `o${at}`).join('\n') }),
  { kind: 'assistant', id: 'a3', text: 'Plan:' },
  tool('p1', 'ExitPlanMode', { plan: '# Do things' }),
  tool('q1', 'AskUserQuestion', asked),
];

const rows = groupTools(items);

test('the conversation as blocks, folded and unfolded', () => {
  const folded = blocksOf(rows, false);
  const text = folded.map((block) => block.text).join('\n');
  assert.match(text, /› Hello\n {2}\[1 image]/);
  assert.match(text, /\[2 images]/);
  assert.match(text, /\/ compact/);
  assert.match(text, /The conversation was compacted here/);
  assert.match(text, /∴ thinking/);
  assert.match(text, /▸ Read 1 file, ran 1 command/);
  assert.match(text, /# Do things/);
  assert.match(text, /Waits for your approval/);
  assert.match(text, /Red or blue\?/);
  const open = blocksOf(rows, true)
    .map((block) => block.text)
    .join('\n');
  assert.match(open, /✕ Bash/);
  assert.match(open, /✓ Read r1 \(2 lines\)/);
  assert.match(open, /\$ ls/);
  assert.match(open, /- a/);
  assert.match(open, /… \d+ more/);
  assert.match(open, /report/);
  assert.match(open, /∴ hmm/);
  assert.match(open, /Compacted:\nsummary/);
  assert.match(open, /done/);
  assert.equal(findBlocks(blocksOf(rows, false), 'HELLO').length, 1);
});

test('the answered question says what was chosen, and one left says so', () => {
  const answered = groupTools([tool('q2', 'AskUserQuestion', asked, { result: 'User has answered your questions: "Red or blue?"="Blue". You can now continue.' }), { kind: 'user', id: 'u9', text: 'ok' }]);
  assert.match(blocksOf(answered, false)[0]?.text ?? '', /● 2\. Blue/);
  const left = groupTools([tool('q3', 'AskUserQuestion', asked), { kind: 'user', id: 'u8', text: 'no' }]);
  assert.match(blocksOf(left, false)[0]?.text ?? '', /○ 1\. Red/);
});

test('the open prompt is the plan first, then the question', () => {
  assert.equal(openPrompt(rows)?.kind, 'plan');
  const open = groupTools([tool('q4', 'AskUserQuestion', asked)]);
  assert.equal(openPrompt(open)?.kind, 'question');
  assert.equal(openPrompt(groupTools([tool('r9', 'Read', {}, { result: 'x' })])), null);
  assert.equal(toolDetails(tool('x', 'Read', null)).length, 0);
});

const entry = (type: string, content: unknown, extra: object = {}) => ({ type, timestamp: new Date().toISOString(), message: { role: type, content }, ...extra });
/** A transcript whose prompt shows this tool call. */
const waiting = (id: string, name: string, input: unknown) => ({ entries: [entry('assistant', [{ type: 'tool_use', id, name, input }])], cursor: 1 });

test('one answer is picked, written, or ticked from many', async () => {
  assert.deepEqual(await askAnswer(fakeDialogs('1'), question), { chosen: [1], written: '' });
  assert.equal(await askAnswer(fakeDialogs(), question), null);
  assert.deepEqual(await askAnswer(fakeDialogs('own', 'green'), question), { chosen: [], written: 'green' });
  assert.equal(await askAnswer(fakeDialogs('own'), question), null);
  const many = { ...question, multiSelect: true };
  const ticked = fakeDialogs('0', '1', '0', 'done');
  assert.deepEqual(await askAnswer(ticked, many), { chosen: [1], written: '' });
});

test('answers and plans are typed in the terminal', async () => {
  const link = createFakeLink({ 'terminal-input': null, 'get-asked-permission': null, 'read-session-tail': waiting('q1', 'AskUserQuestion', asked) });
  const prompt = { id: 'q1', questions: [question] };
  await answerQuestions(link, fakeDialogs('0'), 's1', prompt);
  await answerQuestions(link, fakeDialogs(), 's1', prompt);
  assert.equal(link.callsOf('terminal-input').length, 1);
  link.answer('read-session-tail', waiting('p1', 'ExitPlanMode', { plan: '# P' }));
  await approvePlan(link, fakeDialogs(), 's1', 'p1');
  await changePlan(link, fakeDialogs('more tests'), 's1', 'p1');
  await changePlan(link, fakeDialogs('  '), 's1', 'p1');
  // The number of the plan's first choice, then Up, the text and Enter.
  assert.equal(link.callsOf('terminal-input').length, 5);
  const refused = createFakeLink({ 'get-asked-permission': null, 'read-session-tail': waiting('p1', 'ExitPlanMode', { plan: '# P' }), 'terminal-input': () => Promise.reject(new Error('not allowed')) });
  const dialogs = fakeDialogs();
  await approvePlan(refused, dialogs, 's1', 'p1');
  assert.deepEqual(dialogs.notices, ['not allowed']);
});

test('nothing is typed into a prompt that moved on while the dialog was open, nor over a permission', async () => {
  const link = createFakeLink({ 'terminal-input': null, 'read-session-tail': waiting('other', 'ExitPlanMode', { plan: '# Q' }) });
  const dialogs = fakeDialogs('0');
  await answerQuestions(link, dialogs, 's1', { id: 'q1', questions: [question] });
  assert.equal(link.callsOf('terminal-input').length, 0);
  assert.deepEqual(dialogs.notices, ['That no longer waits for an answer: nothing was typed.']);
  const asking = createFakeLink({ 'terminal-input': null, 'get-asked-permission': { callId: 'c', tool: 'Bash', text: 'ls' }, 'read-session-tail': waiting('p1', 'ExitPlanMode', { plan: '# P' }) });
  await approvePlan(asking, dialogs, 's1', 'p1');
  assert.equal(asking.callsOf('terminal-input').length, 0);
  // An older computer is asked for the entries.
  const old = createFakeLink({ 'terminal-input': null, 'read-session-entries': {} }, { missing: ['read-session-tail'] });
  await changePlan(old, fakeDialogs('x'), 's1', 'p1');
  assert.equal(old.callsOf('read-session-entries').length, 1);
  assert.equal(old.callsOf('terminal-input').length, 0);
});

function engine(answers: Record<string, unknown> = {}) {
  return createFakeLink({
    'read-session-tail': { entries: [entry('user', 'Hello there')], cursor: 10, earlier: 12, before: 99 },
    'read-session-entries': { entries: [entry('assistant', [{ type: 'text', text: 'Hi back' }])], cursor: 20 },
    'read-session-before': { entries: [entry('user', 'Way back')], earlier: 0 },
    'get-project-tree': { projects: [] },
    'get-projects': [{ folder: 'f', projectPath: '/p', sessions: [{ sessionId: 's1', projectPath: '/p', name: 'Chatty' }] }],
    'get-session-states': [{ sessionId: 's1' }],
    'get-session-notices': {},
    'get-confirmations': [],
    'get-asked-permission': null,
    'terminal-input': null,
    'launch-session': { sessionId: 's1' },
    ...answers,
  });
}

test('the chat follows the transcript and reads earlier messages', async () => {
  const link = engine();
  const screen = await renderView(view('sessions.chat'), { sessionId: 's1' }, link, { width: 100, height: 40 });
  assert.match(await screen.frame(), /Hello there/);
  assert.match(await screen.frame(), /12 earlier messages/);
  await screen.run(() => link.emit('projects-changed'));
  assert.match(await screen.frame(), /Hi back/);
  await screen.run(() => link.emit('cli-busy-state', 's1', false));
  await screen.run(() => link.emit('cli-busy-state', 's1', true));
  await screen.press('p', 'return');
  assert.deepEqual(link.callsOf('read-session-before'), [['s1', 99, 10]]);
  assert.match(await screen.frame(), /Way back/);
  await screen.press('d', 'd');
  await screen.press('f');
  await screen.type('back');
  await screen.press('return');
  assert.match(await screen.frame(), /with "back"/);
  await screen.press('escape', 'u', 'escape');
  await screen.press('t');
  assert.equal(screen.place().viewId, 'terminal.live');
  await screen.press('i');
  await screen.type('go on');
  await screen.press('ctrl+s');
  // The keys go with a moment between them.
  await screen.run(() => wait(300));
  assert.equal(link.callsOf('terminal-input').length, 2);
  await screen.destroy();
});

test('a question and a plan are answered from the chat', async () => {
  const ask = entry('assistant', [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: asked }]);
  const link = engine({ 'read-session-tail': { entries: [ask], cursor: 1 } });
  const screen = await renderView(view('sessions.chat'), { sessionId: 's1' }, link, { width: 100, height: 40 });
  await screen.press('q', 'return');
  await screen.run(() => wait(300));
  assert.ok(link.callsOf('terminal-input').length > 0);
  await screen.destroy();
  const plan = entry('assistant', [{ type: 'tool_use', id: 'p1', name: 'ExitPlanMode', input: { plan: '# P' } }]);
  const planned = engine({ 'read-session-tail': { entries: [plan], cursor: 1 } });
  const second = await renderView(view('sessions.chat'), { sessionId: 's1' }, planned, { width: 100, height: 40 });
  await second.press('y');
  assert.match(await second.frame(), /Approve the plan above\? Enter allows it, any other key goes back/);
  assert.equal(planned.callsOf('terminal-input').length, 0);
  await second.press('x', 'return');
  assert.equal(planned.callsOf('terminal-input').length, 0);
  await second.press('escape', 'y', 'return');
  assert.equal(planned.callsOf('terminal-input').length, 1);
  await second.press('c');
  await second.type('x');
  await second.press('ctrl+s');
  await second.run(() => wait(400));
  assert.ok(planned.callsOf('terminal-input').length > 1);
  await second.destroy();
});

test('a click between y and Enter takes the yes of a plan back', async () => {
  const plan = entry('assistant', [{ type: 'tool_use', id: 'p1', name: 'ExitPlanMode', input: { plan: '# P' } }]);
  const planned = engine({ 'read-session-tail': { entries: [plan], cursor: 1 } });
  const screen = await renderView(view('sessions.chat'), { sessionId: 's1' }, planned, { width: 100, height: 40 });
  await screen.press('y');
  await screen.click('Approve the plan above?');
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  await screen.press('return');
  assert.equal(planned.callsOf('terminal-input').length, 0);
  await screen.destroy();
});

test('a session that is not running offers to resume; errors and resets are shown', async () => {
  const link = engine({ 'get-session-states': [], 'read-session-tail': { error: 'Session not found in cache' } });
  const screen = await renderView(view('sessions.chat'), { sessionId: 's1' }, link);
  assert.match(await screen.frame(), /Nothing was said yet/);
  await screen.press('r');
  assert.equal(link.callsOf('launch-session').length, 1);
  link.answer('read-session-tail', { error: 'broken' });
  await screen.run(() => link.emit('projects-changed'));
  assert.match(await screen.frame(), /Error: broken/);
  link.answer('read-session-tail', { reset: true, entries: [entry('user', 'Anew')], cursor: 2 });
  await screen.run(() => link.emit('projects-changed'));
  assert.match(await screen.frame(), /Anew/);
  link.answer('read-session-entries', () => Promise.reject(new Error('lost')));
  await screen.run(() => link.emit('projects-changed'));
  assert.match(await screen.frame(), /Error: lost/);
  await screen.destroy();
});

test('an engine that sends no tail reads it all, and a failed earlier read is said', async () => {
  const link = createFakeLink(
    { 'read-session-entries': { entries: [entry('user', 'All of it')], cursor: 3, earlier: 2, before: 5 }, 'read-session-before': { error: 'gone' }, 'get-project-tree': { projects: [] }, 'get-projects': [], 'get-session-states': [], 'get-session-notices': {}, 'get-confirmations': [] },
    { missing: ['read-session-tail'] },
  );
  const screen = await renderView(view('sessions.chat'), { sessionId: 's1' }, link);
  assert.match(await screen.frame(), /All of it/);
  await screen.press('p', 'return');
  assert.match(await screen.frame(), /gone/);
  await screen.press('p', 'escape');
  await screen.destroy();
});

test('the corners of a tool, a question and a plan', () => {
  const text = (rows: ChatItem[], expanded = false) =>
    blocksOf(groupTools(rows), expanded)
      .map((block) => block.text)
      .join('\n');
  const next: ChatItem = { kind: 'user', id: 'u', text: 'next' };
  assert.match(text([tool('t1', 'Read', {})], true), /… Read t1/);
  assert.match(text([tool('t2', 'Read', {}, { result: 'no', error: true })], true), /✕ Read t2/);
  assert.match(text([tool('t3', 'Read', {}), tool('t4', 'Read', {})]), /▸ .*…/);
  // A call on its own is a line, folded.
  assert.equal(text([tool('t5', 'Read', {})]), '… Read t5');
  const bare = { questions: [{ question: 'Red or blue?', options }] };
  const written = text([tool('q5', 'AskUserQuestion', bare, { result: 'User has answered your questions: "Red or blue?"="green". You can now continue.' }), next]);
  assert.match(written, /^Red or blue\?\n/);
  assert.match(written, /● green/);
  assert.doesNotMatch(written, /not answered/);
  assert.match(text([tool('q6', 'AskUserQuestion', bare, { result: 'no', error: true }), next]), /not answered/);
  assert.match(text([tool('p2', 'ExitPlanMode', { plan: '# P' })]), /Waits for your approval/);
  assert.doesNotMatch(text([tool('p3', 'ExitPlanMode', { plan: '# P' }, { result: 'ok' }), next]), /Waits for your approval/);
});

test('a prompt that is not in the transcript is said to wait in the terminal', async () => {
  const link = engine({ 'get-session-states': [{ sessionId: 's1', attention: true }], 'read-session-tail': { entries: [entry('user', 'Hello there')], cursor: 1 } });
  const screen = await renderView(view('sessions.chat'), { sessionId: 's1' }, link, { width: 100, height: 30 });
  assert.match(await screen.frame(), /waits for your answer: press t/);
  await screen.destroy();
});

test('a change that comes during a read is read on from where that one ended, and nothing shows twice', async () => {
  const slow = Promise.withResolvers<unknown>();
  const answer = { entries: [entry('assistant', [{ type: 'text', text: 'Only once' }])], cursor: 2 };
  const link = engine({
    'read-session-tail': { entries: [entry('user', 'Hello there')], cursor: 1 },
    'read-session-entries': (_session: unknown, cursor: unknown) => {
      if (cursor === 1) return slow.promise;
      return { entries: [], cursor: 2 };
    },
  });
  const screen = await renderView(view('sessions.chat'), { sessionId: 's1' }, link, { width: 100, height: 30 });
  await screen.run(() => {
    link.emit('projects-changed');
    link.emit('projects-changed');
  });
  await screen.run(() => slow.resolve(answer));
  await screen.run(() => wait(20));
  assert.deepEqual(
    link.callsOf('read-session-entries').map((call) => call[1]),
    [1, 2],
  );
  assert.equal((await screen.frame()).split('Only once').length, 2);
  await screen.destroy();
});

test('a message left unsent stays as the draft of the session, and goes once it is sent', async () => {
  const link = engine();
  const screen = await renderView(view('sessions.chat'), { sessionId: 's1' }, link, { width: 100, height: 40 });
  // Read in the chat, the session is seen: it is not told of.
  assert.deepEqual(link.callsOf('set-viewing'), [['s1']]);
  await screen.press('i');
  await screen.type('half a thought');
  await screen.press('escape');
  assert.equal(link.callsOf('terminal-input').length, 0);
  assert.ok(screen.hints().some((hint) => hint.label === 'go on writing'));
  await screen.press('i');
  assert.match(await screen.frame(), /half a thought/);
  await screen.press('ctrl+s');
  await screen.run(() => wait(500));
  assert.deepEqual(link.callsOf('terminal-input')[0], ['s1', '\u001b[200~half a thought\u001b[201~']);
  // Sent, the box is empty and still written.
  assert.equal(screen.hosts.stores.drafts.read('chat:s1'), '');
  assert.ok(screen.hints().some((hint) => hint.label === 'send'));
  await screen.destroy();
});

test('a session that gets another id keeps the text in the open dialog of its message', async () => {
  const link = engine();
  const screen = await renderView(view('sessions.chat'), { sessionId: 's1' }, link, { width: 100, height: 40 });
  await screen.press('i');
  await screen.type('half');
  await screen.run(() => screen.hosts.stores.drafts.move('chat:s1', 'chat:s7'));
  await screen.type(' more');
  assert.match(await screen.frame(), /half more/);
  assert.equal(screen.hosts.stores.drafts.read('chat:s7'), 'half more');
  await screen.destroy();
});
