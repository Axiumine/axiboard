// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Acting on the messages of the chat: their menu, the files and the change, pictures, plans and interfaces, and going
// between the user's own requests.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { MouseButtons } from '@opentui/core/testing';
import { png } from '../support/png';
import type { Rendered } from '../support/render-view';
import { chatEngine, folder, said, sent, showChat, typed, type Folder, type Given } from './support/chat';
import { wait } from './support/pick';

const picture = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png(4, 4) } };
const call = (id: string, name: string, input: unknown, minute: number) => said('assistant', [{ type: 'tool_use', id, name, input }], minute);
const result = (id: string, content: unknown, minute: number) => said('user', [{ type: 'tool_result', tool_use_id: id, content }], minute);
const ui = 'root = Stack([b])\nb = Button("Yes", Action([@ToAssistant("Do it")]))';

function conversation({ code }: Folder): unknown[] {
  return [
    said('user', [{ type: 'text', text: 'look at `a.ts:1` please' }, picture, picture, picture, picture, picture]),
    said('assistant', [{ type: 'text', text: 'Like this:\n```ts\nconst a = 1;\n```' }], 1),
    call('e1', 'Edit', { file_path: code, old_string: 'one', new_string: 'two' }, 2),
    result('e1', 'ok', 2),
    call('p1', 'ExitPlanMode', { plan: '# Plan it\nStep', planFilePath: code }, 3),
    result('p1', 'approved', 3),
    call('u1', 'mcp__axiboard__show_ui', { title: 'Pick one', ui }, 4),
    result('u1', 'Shown to the user in Axiboard: axiboard-ui://AbCdE12345 (Pick one)', 4),
    said('assistant', [{ type: 'text', text: 'All done' }], 5),
    said('user', 'second ask', 6),
  ];
}

async function open(t: TestContext, given: (at: Folder) => Given = (at) => ({ entries: conversation(at) })) {
  const at = folder(t);
  const link = chatEngine(at, given(at));
  const screen = await showChat(link, { height: 80 });
  return { at, link, screen };
}

/** Opens the menu of the block that shows a text, and takes the action that a few letters name. */
async function act(screen: Rendered, on: string, action: string): Promise<void> {
  const frame = await screen.frame();
  const y = frame.split('\n').findIndex((line) => line.includes(on));
  await screen.run(() => screen.setup.mockMouse.click(frame.split('\n')[y]?.indexOf(on) ?? 0, y, MouseButtons.RIGHT));
  assert.match(await screen.frame(), /This message/);
  await screen.type(action);
  await screen.press('return');
  await screen.run(() => wait(50));
}

test('a message is copied, its code block too, and the files it names are opened at their line', async (t) => {
  const { at, link, screen } = await open(t);
  link.answer('resolve-terminal-files', [{ filePath: at.code, line: 1 }, null, { url: 'x' }]);
  await act(screen, 'look at', 'Copy text');
  assert.match(await screen.frame(), /clipboard|cannot copy/);
  await act(screen, 'const a', 'code block 1');
  assert.match(await screen.frame(), /clipboard|cannot copy/);
  await act(screen, 'look at', 'Open a file');
  assert.deepEqual(screen.place(), { viewId: 'files.session-file', target: { sessionId: 's1', focusOn: { filePath: at.code, panel: '1', line: '1' } } });
  link.answer('resolve-terminal-files', [{ choices: [{ filePath: '/x/a', label: 'first' }, { filePath: '/x/b' }] }]);
  await act(screen, 'look at', 'Open a file');
  assert.match(await screen.frame(), /Open which file\?/);
  await screen.press('down', 'return');
  assert.equal(screen.place().target.focusOn?.['filePath'], '/x/b');
  await act(screen, 'look at', 'Open a file');
  await screen.press('escape');
  link.answer('resolve-terminal-files', null);
  await act(screen, 'look at', 'Open a file');
  assert.match(await screen.frame(), /No file of those names was found\./);
});

test('the pictures of a message are shown, and one at a time on their own screen', async (t) => {
  const { screen } = await open(t);
  assert.match(await screen.frame(), /\+1/);
  await act(screen, 'look at', 'View the 5');
  assert.match(await screen.frame(), /Image 1 of 5/);
  await screen.press('left');
  assert.match(await screen.frame(), /Image 5 of 5/);
  await screen.press('right');
  assert.match(await screen.frame(), /Image 1 of 5/);
  await screen.press('escape');
  assert.match(await screen.frame(), /second ask/);
});

test('a tool unfolds with its change, and the change is read as a diff', async (t) => {
  const { screen } = await open(t);
  await act(screen, '✓ Edit', 'Show the details');
  assert.match(await screen.frame(), /\+ two/);
  await act(screen, '✓ Edit', 'Fold it');
  assert.doesNotMatch(await screen.frame(), /\+ two/);
  await act(screen, '✓ Edit', 'View the change');
  assert.match(await screen.frame(), /two/);
  // Escape closes the find of the diff first.
  await screen.press('/', 'escape');
  assert.doesNotMatch(await screen.frame(), /second ask/);
  await screen.press('escape');
  assert.match(await screen.frame(), /second ask/);
});

test('a plan is read, copied and its file opened', async (t) => {
  const { at, link, screen } = await open(t);
  link.answer('resolve-terminal-files', [{ filePath: at.code }]);
  await act(screen, 'Plan it', 'Read the plan');
  assert.match(await screen.frame(), /Step/);
  await screen.press('y');
  assert.match(await screen.frame(), /clipboard|cannot copy/);
  await screen.press('escape');
  await act(screen, 'Plan it', 'Copy the plan');
  await act(screen, 'Plan it', 'plan file');
  assert.equal(screen.place().viewId, 'files.session-file');
});

test('an interface shows in the chat, and is answered on its own screen', async (t) => {
  const { link, screen } = await open(t);
  assert.match(await screen.frame(), /Interactive UI: Pick one[\s\S]*\[ Yes ][\s\S]*Press m to answer it\./);
  await act(screen, 'Interactive UI', 'Copy its source');
  await act(screen, 'Interactive UI', 'Open the interface');
  await screen.press('return');
  await sent(screen);
  assert.deepEqual(typed(link), ['\u001b[200~Do it\u001b[201~', '\r']);
  assert.match(await screen.frame(), /The answer was sent to the session\./);
  await screen.press('escape');
  assert.match(await screen.frame(), /second ask/);
});

test('an interface that runs, fails, cannot be read or is long says so', async (t) => {
  const names = Array.from({ length: 30 }, (_, at) => `t${at}`);
  const texts = names.map((name, at) => `${name} = TextContent("row ${at}")`);
  const long = `root = Stack([${names.join(', ')}])\n${texts.join('\n')}`;
  const entries = [
    call('a', 'show_ui', { title: 'Bad', ui: '%%%' }, 0),
    result('a', 'Shown', 0),
    call('b', 'show_ui', { title: 'Long', ui: long }, 1),
    result('b', 'Shown', 1),
    call('c', 'show_ui', { title: 'Failed', ui: 'x' }, 2),
    said('user', [{ type: 'tool_result', tool_use_id: 'c', content: 'Unknown component', is_error: true }], 2),
    call('d', 'show_ui', { title: 'Runs', ui: 'x' }, 3),
  ];
  const { screen } = await open(t, () => ({ entries }));
  const frame = await screen.frame();
  assert.match(frame, /could not be shown/);
  assert.match(frame, /There is more: press m to open it\./);
  assert.match(frame, /Unknown component/);
  assert.match(frame, /Preparing the interface…/);
});

test('the keys select a message, and go between the requests, reading earlier ones at the oldest', async (t) => {
  let reads = 0;
  const earlier = () => (++reads === 1 ? { entries: [], earlier: 3, before: 5 } : { entries: [said('user', 'oldest ask', -5)], earlier: 0 });
  const { link, screen } = await open(t, (at) => ({ answers: { 'read-session-tail': { entries: conversation(at), cursor: 1, earlier: 5, before: 9 }, 'read-session-before': earlier } }));
  const chosen = async (): Promise<unknown> => {
    await screen.press('m');
    await screen.type('Ask an agent');
    await screen.press('return');
    return screen.place().target.focusOn?.['text'];
  };
  await screen.press(']', ']');
  assert.equal(await chosen(), 'second ask');
  await screen.press('[');
  assert.equal(await chosen(), 'All done');
  await screen.press(']', 'escape');
  assert.ok(!screen.hints().some((hint) => hint.label === 'unselect'));
  await screen.press(',');
  assert.equal(await chosen(), 'second ask');
  await screen.press(',');
  assert.equal(await chosen(), 'look at `a.ts:1` please');
  await screen.press(',');
  await screen.run(() => wait(100));
  assert.equal(link.callsOf('read-session-before').length, 2);
  assert.equal(await chosen(), 'oldest ask');
  // Nothing is older.
  await screen.press(',');
  assert.equal(await chosen(), 'oldest ask');
  await screen.press('.');
  assert.equal(await chosen(), 'look at `a.ts:1` please');
  await screen.press('.', '.');
  assert.ok(!screen.hints().some((hint) => hint.label === 'unselect'));
});

test('with no request read yet, the latest of the earlier ones is the one gone to', async (t) => {
  const answers = { 'read-session-tail': { entries: [said('assistant', [{ type: 'text', text: 'still at it' }], 1)], cursor: 1, earlier: 5, before: 9 }, 'read-session-before': { entries: [said('user', 'first ask', -9), said('user', 'later ask', -5)], earlier: 0 } };
  const { screen } = await open(t, () => ({ answers }));
  await screen.press(',');
  await screen.run(() => wait(100));
  await screen.press('m');
  await screen.type('Ask an agent');
  await screen.press('return');
  assert.equal(screen.place().target.focusOn?.['text'], 'later ask');
});

test('with prompt navigation turned off in the settings, no key goes between the requests', async (t) => {
  const { screen } = await open(t, (at) => ({ entries: conversation(at), settings: { promptNavigation: false } }));
  await screen.press(',', '.', 'shift+p');
  assert.doesNotMatch(await screen.frame(), /Your prompts/);
  assert.ok(!screen.hints().some((hint) => hint.label === 'previous prompt' || hint.label === 'unselect'));
  // The keys that select a message stay.
  await screen.press('[');
  assert.ok(screen.hints().some((hint) => hint.label === 'unselect'));
});

test('the requests are listed with their time, and older ones read from the list', async (t) => {
  const { link, screen } = await open(t, (at) => ({ answers: { 'read-session-tail': { entries: [...conversation(at), { type: 'user', message: { role: 'user', content: 'no time' } }], cursor: 1, earlier: 5, before: 9 }, 'read-session-before': {} } }));
  await screen.press('shift+p');
  assert.match(await screen.frame(), /Your prompts[\s\S]*Load earlier messages[\s\S]*second ask/);
  await screen.press('escape', 'shift+p', 'up', 'return');
  await screen.press('shift+p');
  await screen.type('Load earlier');
  await screen.press('return');
  await screen.run(() => wait(50));
  assert.equal(link.callsOf('read-session-before').length, 1);
  await screen.press('shift+p', 'return');
});

test('a click selects a message, a small picture opens it, and a menu or a question left does nothing', async (t) => {
  const broken = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } };
  const { screen } = await open(t, () => ({ entries: [said('user', [{ type: 'text', text: 'see this' }, broken])] }));
  await screen.run(() => wait(100));
  await screen.click('see this');
  assert.ok(screen.hints().some((hint) => hint.label === 'unselect'));
  await screen.press('m', 'escape', 'a', 'escape', 'f', 'escape');
  assert.equal(screen.place().viewId, 'sessions.chat');
  await screen.press('a', 'return');
  assert.deepEqual(screen.place().target.focusOn, { from: 's1', text: '' });
  await screen.click('[image]');
  assert.match(await screen.frame(), /cannot show this file[\s\S]*Image 1 of 1/);
});

test('a find ends with escape, the latest message is asked about, and a folded group opens', async (t) => {
  const reads = [call('r1', 'Read', { file_path: '/w/one' }, 0), result('r1', 'x', 0), call('r2', 'Read', { file_path: '/w/two' }, 1), result('r2', [{ type: 'text', text: 'y' }, picture], 1)];
  const { screen } = await open(t, () => ({ entries: [...reads, said('assistant', [{ type: 'text', text: 'end' }], 2)] }));
  await screen.click('— ');
  assert.ok(!screen.hints().some((hint) => hint.label === 'unselect'));
  await act(screen, '▸ Read 2 files', 'Show the details');
  assert.match(await screen.frame(), /▾ Read 2 files[\s\S]*Read \/w\/one/);
  await act(screen, '▾ Read 2 files', 'Fold it');
  assert.doesNotMatch(await screen.frame(), /Read \/w\/one/);
  await act(screen, '▸ Read 2 files', 'Show the details');
  await act(screen, '✓ Read /w/two', 'Show the details');
  await act(screen, '✓ Read /w/two', 'View the image');
  await screen.press('escape', 'a', 'down', 'return');
  assert.equal(screen.place().viewId, 'agents.ask');
  await screen.press('f');
  await screen.type('end');
  await screen.press('return');
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /with "end"/);
});

test('a chat with nothing said offers nothing to act on', async (t) => {
  const { screen } = await open(t, () => ({ entries: [], options: { missing: ['get-agents'] } }));
  await screen.press('[', ']', ',', '.');
  assert.ok(!screen.hints().some((hint) => hint.label === 'message' || hint.label === 'ask an agent'));
});
