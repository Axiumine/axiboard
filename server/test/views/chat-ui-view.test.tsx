// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A shown interface used with the keys and the mouse, and the view of one opened by its id.
import { TextRenderable } from '@opentui/core';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { UiView, type UiViewProps } from '../../src/views/sessions/ui-view';
import { VIEWS } from '../../src/views/sessions/index';
import { createFakeLink, type Answers } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';
import { viewIn, wait } from './support/pick';
import { renderView } from './support/screens';

const SOURCE = [
  '$env = "st"',
  '$show = true',
  'root = Stack([f, tabs, more, pictures])',
  'pictures = Stack([Image("broken", "data:image/png;base64,AAAA")])',
  'f = Form("deploy", actions, [name, when, size, pick, notes, key, mode])',
  'name = FormControl("Name", Input("name", "you", "text", {required: true}))',
  'when = FormControl("When", DatePicker("when"))',
  'size = FormControl("Size", Slider("size", "discrete", 1, 5))',
  'pick = FormControl("Env", Select("env", [SelectItem("st", "Staging"), SelectItem("pr", "Production")], "choose", null, $env))',
  'notes = FormControl("Notes", TextArea("notes"))',
  'key = FormControl("Key", Input("key", "secret", "password"))',
  'mode = FormControl("Mode", RadioGroup("mode", [RadioItem("Fast", "quick", "f")]))',
  'actions = Buttons([send, link, reset])',
  'send = Button("Send", Action([@ToAssistant("Deploy")]))',
  'link = Button("Docs", Action([@OpenUrl("https://example.org")]), "secondary")',
  'reset = Button("Other", Action([@Set($env, "pr")]), "secondary")',
  'tabs = Tabs([TabItem("a", "One", [TextContent("first")]), TabItem("b", "Two", [TextContent("second")])])',
  'more = Modal("Edit", $show, [TextContent("inside")])',
].join('\n');

const answers: Answers = { 'get-session-states': [{ sessionId: 's1' }], 'terminal-input': null };

async function show(props: Partial<UiViewProps> = {}, extra: Answers = {}) {
  const link = createFakeLink({ ...answers, ...extra });
  const hosts = createHosts(link, 'sessions.interface', { sessionId: 's1' });
  const screen = await renderInShell(createElement(UiView, { source: SOURCE, sessionId: 's1', focused: true, ...props }), hosts, { width: 100, height: 50 });
  return { link, screen };
}

test('fields are written, choices made, and the form sent', async (t) => {
  const { link, screen } = await show();
  t.after(screen.destroy);
  // Name.
  await screen.press('return');
  await screen.type('Ann');
  await screen.press('return');
  assert.match(await screen.frame(), /Name: Ann/);
  // When: a date that cannot be read is said, a good one is kept.
  await screen.press('down', 'return');
  await screen.type('soon');
  await screen.press('return');
  assert.match(await screen.frame(), /Write the date as YYYY-MM-DD\./);
  await screen.press('return');
  await screen.type('2026-03-04');
  await screen.press('return');
  assert.match(await screen.frame(), /When: 2026-03-04/);
  await screen.press('return');
  await screen.press('return');
  // Size: a number.
  await screen.press('down', 'return');
  await screen.type('big');
  await screen.press('return');
  assert.match(await screen.frame(), /Write a number\./);
  await screen.press('return');
  await screen.type('4');
  await screen.press('return');
  assert.match(await screen.frame(), /Size: 4/);
  await screen.press('return', 'return');
  // Env, notes, key and mode.
  await screen.press('down', 'return', 'escape');
  await screen.press('return', 'down', 'return');
  assert.match(await screen.frame(), /Env: Production/);
  await screen.press('down', 'return');
  await screen.type('n');
  await screen.press('ctrl+s');
  await screen.press('down', 'return');
  await screen.type('pw');
  await screen.press('return');
  await screen.press('return', 'escape');
  assert.match(await screen.frame(), /Key: ••/);
  await screen.press('down', 'return');
  assert.match(await screen.frame(), /\(●\) Fast/);
  await screen.press('down', 'return');
  await screen.run(() => wait(500));
  assert.match(String(link.callsOf('terminal-input')[0]?.[1]), /Deploy\nname: Ann\nwhen: 2026-03-04T00:00:00\.000Z\nsize: 4\nenv: pr\nnotes: n\nkey: pw\nmode: f/);
  assert.match(await screen.frame(), /The answer was sent to the session\./);
});

test('a link asks first, a variable that is set moves its field, tabs and the dialog follow', async (t) => {
  const { screen } = await show();
  t.after(screen.destroy);
  await screen.click('[ Docs ]');
  assert.match(await screen.frame(), /Open this link\?/);
  await screen.press('n');
  await screen.click('[ Docs ]');
  await screen.press('y');
  assert.match(await screen.frame(), /clipboard|cannot copy/);
  await screen.click('[ Other ]');
  assert.match(await screen.frame(), /Env: Production/);
  await screen.click('Two');
  assert.match(await screen.frame(), /second/);
  assert.match(await screen.frame(), /inside/);
  await screen.click('[ Close ]');
  assert.doesNotMatch(await screen.frame(), /inside/);
  // A click on words, or on a picture, does nothing.
  await screen.click('second');
  await screen.run(() => wait(100));
  await screen.click('[image]');
});

test('what a button says is held while the session asks something', async (t) => {
  const asking = { 'get-session-states': [{ sessionId: 's1', attention: true }], 'get-confirmations': [], 'get-asked-permission': { callId: 'c', tool: 'Bash', text: 'ls' }, 'read-session-tail': {} };
  const { link, screen } = await show({ source: 'root = Stack([b])\nb = Button("Yes")' }, asking);
  t.after(screen.destroy);
  await screen.press('return');
  await screen.run(() => wait(50));
  assert.match(await screen.frame(), /Not sent: the CLI is asking something/);
  assert.equal(link.callsOf('terminal-input').length, 0);
});

test('a button that cannot send says why, and the source is shown on s', async (t) => {
  const { link, screen } = await show({ sessionId: '' });
  t.after(screen.destroy);
  await screen.click('[ Send ]');
  assert.match(await screen.frame(), /Name: This field is required/);
  await screen.click('Name: you');
  await screen.type('Ann');
  await screen.press('return');
  await screen.click('[ Send ]');
  assert.match(await screen.frame(), /Not sent: there is no session to send it to\./);
  assert.equal(link.callsOf('terminal-input').length, 0);
  await screen.press('up', 'k', 'j', 'pagedown', 'pageup', 's');
  await screen.run(() => wait(50));
  await screen.press('s');
});

test('escape closes it where it stands over something, and a source that cannot be shown says so', async (t) => {
  let closed = 0;
  const { screen } = await show({ source: 'root = Nope("x")', close: () => (closed += 1) });
  t.after(screen.destroy);
  assert.match(await screen.frame(), /This interface could not be shown \(s shows the source\)/);
  await screen.press('s');
  assert.match(await screen.frame(), /root = Nope/);
  await screen.press('return', 'down', 'escape');
  assert.equal(closed, 1);
});

test('a source with problems shows what it can, under them', async (t) => {
  const { screen } = await show({ source: 'root = Stack([t, n])\nt = TextContent("kept")\nn = Nope("x")' });
  t.after(screen.destroy);
  assert.match(await screen.frame(), /This interface has problems[\s\S]*kept/);
});

test('an interface opens by its id, and one that is gone says so', async () => {
  const view = viewIn(VIEWS, 'sessions.interface');
  const record = { id: 'AbCdE12345', sessionId: 's2', projectId: null, title: 'Release plan', source: 'root = Stack([t])\nt = TextContent("Hello")', createdAt: Date.now() };
  const link = createFakeLink({}, { computer: { 'get-gen-ui': record } });
  const screen = await renderView(view, { sessionId: 's1', focusOn: { id: record.id } }, link);
  assert.match(await screen.frame(), /Release plan[\s\S]*Hello/);
  assert.deepEqual(link.callsOf('get-gen-ui'), [['AbCdE12345']]);
  const own = await renderView(view, { focusOn: { id: record.id } }, link);
  assert.match(await own.frame(), /Hello/);
  const gone = await renderView(view, { sessionId: 's1' }, link);
  assert.match(await gone.frame(), /This interface is no longer available\./);
  const waiting = await renderView(view, { sessionId: 's1', focusOn: { id: 'x' } }, createFakeLink({}, { computer: { 'get-gen-ui': () => new Promise(() => undefined) } }));
  assert.match(await waiting.frame(), /Loading…/);
  const failed = await renderView(view, { sessionId: 's1', focusOn: { id: 'x' } }, createFakeLink());
  assert.match(await failed.frame(), /No answer for get-gen-ui/);
});

test('an interface with too many lines or problems is cut with a word, and no button of a cut one is pressed', async (t) => {
  const buttons = Array.from({ length: 1010 }, (_, index) => `Button("B${index}")`).join(', ');
  const many = await show({ source: `root = Stack([Buttons([${buttons}])])` });
  t.after(many.screen.destroy);
  await many.screen.press('return');
  assert.match(await many.screen.frame(), /Not all of this interface can be shown here/);
  assert.deepEqual(many.link.callsOf('terminal-input'), []);
  await many.screen.press(...Array.from({ length: 30 }, () => 'pagedown'));
  assert.match(await many.screen.frame(), /10 more lines are not shown here/);
  const names = Array.from({ length: 60 }, (_, index) => `x${index}`);
  const defined = names.map((name, index) => `${name} = Nope${index}()`).join('\n');
  const wrong = await show({ source: `root = Stack([${names.join(', ')}])\n${defined}` });
  t.after(wrong.screen.destroy);
  await wrong.screen.press(...Array.from({ length: 30 }, () => 'pagedown'));
  assert.match(await wrong.screen.frame(), /… 10 more problems/);
});

test('a line of an interface with very many lines of its own is drawn by its rows on screen, not as one text', async (t) => {
  const { screen } = await show({ source: `root = Stack([Callout("info", "Long", "${'row\\n'.repeat(1500)}last")])` });
  t.after(screen.destroy);
  assert.match(await screen.frame(), /info: Long: row/);
  const line = screen.setup.renderer.root.findDescendantById('ui-0');
  assert.deepEqual(
    line?.getChildren().map((child) => child instanceof TextRenderable),
    [false],
  );
});
