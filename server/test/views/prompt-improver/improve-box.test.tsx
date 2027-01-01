// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Improve prompt" over a session: the prompt read from its terminal, the run, and the rewrite put back as the desktop
// does. The terminal is a real embedded one; no engine runs.
import { DEFAULT_SETTINGS, DEFAULT_TEMPLATE } from '@axiboard/shared/prompt-improver-model';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import type { BoxRenderable } from '@opentui/core';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement, useEffect, useRef } from 'react';
import { App, createAppHosts } from '../../../src/ui/app';
import type { ViewDefinition, ViewProps } from '../../../src/ui/contract';
import { useReadableTerminal } from '../../../src/ui/prompt-box';
import { createStore } from '../../../src/ui/store';
import { TerminalBox, terminalIn, type TerminalHandle } from '../../../src/ui/terminal-box';
import { VIEWS as IMPROVER } from '../../../src/views/prompt-improver/index';
import { ImproveBox } from '../../../src/views/prompt-improver/improve-box';
import type { Panel } from '../../../src/views/prompt-improver/panel';
import { createDemoLink } from '../../support/demo-data';
import type { Answers } from '../../support/fake-link';
import { createFakeLink } from '../../support/fake-link';
import { draw } from '../../support/harness';
import { createHosts, renderInShell } from '../../support/render-view';

const RULE = '─'.repeat(40);
const SCREENS: Readonly<Record<string, string>> = {
  s1: `${RULE}\r\n❯ fix the map\r\n${RULE}`,
  s2: '› 1. Update now\r\n  2. Skip\r\n\r\n  press enter to continue',
  // An empty box.
  s4: `${RULE}\r\n❯ \r\n${RULE}`,
  // The id "s1" takes once its CLI has said it.
  s9: `${RULE}\r\n❯ fix the map\r\n${RULE}`,
};
const nothing = (): void => undefined;

/** The terminal of the session, with what its CLI shows. */
function Terminal({ target }: ViewProps) {
  const sessionId = target.sessionId ?? '';
  const frame = useRef<BoxRenderable>(null);
  const handle = useRef<TerminalHandle>(null);
  useReadableTerminal(sessionId, () => terminalIn(frame.current));
  useEffect(() => handle.current?.write(SCREENS[sessionId] ?? ''), [sessionId]);
  return (
    <box ref={frame} flexDirection="column" height={10}>
      <TerminalBox handle={handle} focused={false} onInput={nothing} onResize={nothing} />
    </box>
  );
}

const Chat = () => <text>the chat</text>;

const VIEWS: readonly ViewDefinition[] = [...IMPROVER, { id: 'terminal.live', title: 'Terminal', scope: 'session', component: Terminal }, { id: 'sessions.chat', title: 'Chat', scope: 'session', component: Chat }];

/** What a test may answer its own way. */
const METHODS: readonly RemoteMethod[] = ['get-prompt-improver-settings', 'get-session-states', 'terminal-input', 'cancel-prompt-improvement', 'improve-prompt', 'get-confirmations', 'read-session-tail', 'get-projects'];

const info = (over: object = {}) => ({ settings: { ...DEFAULT_SETTINGS, ...over }, defaultTemplate: DEFAULT_TEMPLATE, placeholders: [], clis: ['claude', 'codex'] });
const idle = [{ sessionId: 's1' }, { sessionId: 's2' }, { sessionId: 's3' }];
const wait = (): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, 120));

async function open(answers: Answers = {}) {
  const link = createDemoLink();
  const given: Answers = { 'get-prompt-improver-settings': info(), 'get-session-states': idle, 'terminal-input': {}, 'cancel-prompt-improvement': {}, 'improve-prompt': { ok: true, text: 'Better prompt', engine: 'codex', ms: 3200 }, ...answers };
  for (const method of METHODS.filter((one) => one in given)) link.answer(method, given[method]);
  const hosts = createAppHosts(VIEWS);
  const screen = await draw(<App link={link} views={VIEWS} hosts={hosts} quit={nothing} />, { width: 130, height: 34 });
  const improve = () => screen.press('ctrl+]', 'shift+b');
  const offered = () =>
    hosts.commands.offered
      .get()
      .flat()
      .find(({ id }) => id === 'improve-prompt');
  const typed = () => link.callsOf('terminal-input').map(([, data]) => data);
  return { ...screen, link, hosts, improve, offered, typed };
}

/** An answer the test gives when it wants. */
function later() {
  const waiting: ((value: unknown) => void)[] = [];
  const answer = (): Promise<unknown> => new Promise((resolve) => waiting.push(resolve));
  return { answer, give: (value: unknown) => waiting.shift()?.(value) };
}

test('the prompt in the terminal is read, rewritten, and replaces what the box held', async () => {
  const screen = await open();
  await screen.click('Add the tide table');
  await screen.improve();
  const frame = await screen.frame();
  assert.match(frame, /Improve prompt[\s\S]*Goes into Add the tide table · Claude Code · work\/harbor-app/);
  assert.match(frame, /Prompt for Claude Code[\s\S]*fix the map[\s\S]*Read from the terminal\. Correct it here if needed\./);
  // The desktop's Mod+Enter: it improves, and then replaces.
  await screen.press('ctrl+s');
  assert.deepEqual(screen.link.callsOf('improve-prompt'), [['s1', 'fix the map', { mode: 'recent', runtime: 'claude' }]]);
  assert.match(await screen.frame(), /Improved prompt · Codex · 3\.2 s[\s\S]*Better prompt[\s\S]*Original prompt[\s\S]*fix the map[\s\S]*Nothing is sent/);
  // A second press while the first one types does nothing.
  await screen.press('ctrl+s', 'ctrl+s');
  await screen.run(wait);
  assert.deepEqual(screen.typed(), [`\x05${'\x7f'.repeat(15)}`, 'Better prompt']);
  assert.doesNotMatch(await screen.frame(), /Improve prompt/);
  assert.equal(screen.hosts.navigation.places.get().top.viewId, 'terminal.live');
  await screen.destroy();
});

test('a long rewrite opens at its first line, to be read before it replaces the prompt', async () => {
  const text = Array.from({ length: 40 }, (_, at) => `line ${at + 1}`).join('\n');
  const screen = await open({ 'improve-prompt': { ok: true, text, engine: 'codex', ms: 10 } });
  await screen.click('Add the tide table');
  await screen.improve();
  await screen.press('ctrl+s');
  const frame = await screen.frame();
  assert.match(frame, /line 1 [\s\S]*line 8 [\s\S]*Original prompt/);
  assert.doesNotMatch(frame, /line 40/);
  await screen.destroy();
});

test('the context is chosen for one run, and the buttons are walked with tab and the arrows', async () => {
  const screen = await open();
  await screen.click('Add the tide table');
  await screen.improve();
  await screen.press('tab', 'tab', 'return');
  assert.match(await screen.frame(), /Context: Prompt only/);
  await screen.press('return', 'return');
  await screen.press('right', 'return');
  assert.deepEqual(screen.link.callsOf('improve-prompt'), [['s1', 'fix the map', { mode: 'none', runtime: 'claude' }]]);
  // On the result: to the original, then to "Try again".
  await screen.press('tab', 'down', 'up', 'tab', 'tab', 'return');
  assert.equal(screen.link.callsOf('improve-prompt').length, 2);
  await screen.press('tab', 'tab', 'tab', 'tab', 'return');
  assert.match(await screen.frame(), /clipboard|cannot copy/);
  // Corrected in its field, the rewrite is typed as it is then. It opens at its start: End goes after the word.
  await screen.press('tab', 'tab', 'tab');
  await screen.press('end');
  await screen.type('!');
  await screen.press('tab', 'tab', 'tab', 'tab', 'tab', 'return');
  assert.deepEqual(screen.typed(), ['Better prompt!']);
  assert.doesNotMatch(await screen.frame(), /Improve prompt/);
  await screen.improve();
  await screen.press('tab', 'right', 'left', 'shift+tab', 'tab', 'return');
  assert.doesNotMatch(await screen.frame(), /Improve prompt/);
  await screen.improve();
  await screen.press('ctrl+r', 'tab', 'tab', 'return');
  assert.doesNotMatch(await screen.frame(), /Improve prompt/);
  await screen.destroy();
});

test('a run is stopped by its key, by escape and by its button, and one left behind says nothing', async () => {
  const run = later();
  const screen = await open({ 'improve-prompt': run.answer });
  await screen.click('Add the tide table');
  await screen.improve();
  await screen.press('ctrl+r');
  assert.match(await screen.frame(), /Improving…/);
  // Pressed again while it runs, "Improving…" starts no second run.
  await screen.press('tab', 'tab', 'tab', 'return', 'tab');
  assert.equal(screen.link.callsOf('improve-prompt').length, 1);
  await screen.press('ctrl+x', 'escape', 'tab', 'return');
  assert.equal(screen.link.callsOf('cancel-prompt-improvement').length, 3);
  await screen.run(() => run.give({ ok: false, cancelled: true }));
  assert.doesNotMatch(await screen.frame(), /could not be improved|Improving…/);
  // Opened again while it runs: the old run is stopped, and what it answers goes nowhere.
  await screen.press('shift+tab', 'ctrl+r');
  const command = screen.offered() ?? assert.fail('not offered');
  await screen.run(command.run);
  assert.equal(screen.link.callsOf('cancel-prompt-improvement').length, 4);
  await screen.run(() => run.give({ ok: true, text: 'Late' }));
  assert.doesNotMatch(await screen.frame(), /Late/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /Improve prompt/);
  await screen.destroy();
});

test('a run that fails says why, and an empty prompt is not sent', async () => {
  let turn = 0;
  const answer = () => {
    turn += 1;
    if (turn === 3) throw new Error('lost');
    return turn === 1 ? { ok: false, error: 'CLI not found' } : { ok: false };
  };
  const screen = await open({ 'improve-prompt': answer });
  await screen.click('Add the tide table');
  await screen.improve();
  for (const said of [/CLI not found/, /could not be improved/, /lost/]) {
    await screen.press('ctrl+r');
    assert.match(await screen.frame(), said);
  }
  await screen.press('escape');
  // The side bar cuts the title to keep the CLI's name.
  await screen.click('Export to Markdo');
  await screen.improve();
  await screen.press('ctrl+r');
  assert.match(await screen.frame(), /There is no prompt to improve\./);
  await screen.destroy();
});

test('with no terminal on screen the prompt is written, and only inserted', async () => {
  const screen = await open({ 'improve-prompt': { ok: true } });
  await screen.run(() => screen.hosts.navigation.navigation.open('sessions.chat', { sessionId: 's1' }));
  await screen.improve();
  assert.match(await screen.frame(), /The terminal is not open\. Write or paste the prompt here\./);
  await screen.type('fix it');
  await screen.press('ctrl+r');
  // Nothing rewritten, nothing to type.
  await screen.press('ctrl+s');
  assert.deepEqual(screen.typed(), []);
  screen.link.answer('improve-prompt', { ok: true, text: '  ' });
  await screen.press('ctrl+r', 'ctrl+s');
  assert.match(await screen.frame(), /There is nothing to put in the session\./);
  screen.link.answer('improve-prompt', { ok: true, text: 'Better' });
  await screen.press('ctrl+r');
  assert.match(await screen.frame(), /could not be read for sure/);
  // Replace, pressed all the same, says why not.
  await screen.press('shift+tab', 'return');
  assert.deepEqual(screen.typed(), []);
  await screen.press('ctrl+s');
  assert.deepEqual(screen.typed(), ['Better']);
  assert.equal(screen.hosts.navigation.places.get().top.viewId, 'terminal.live');
  await screen.destroy();
});

test('nothing is typed into a menu, over a working session, or when the session cannot be read', async () => {
  const screen = await open();
  await screen.click('Fix the map zoom');
  await screen.improve();
  assert.match(await screen.frame(), /Codex is showing a menu\. Write or paste the prompt here\./);
  await screen.type('fix it');
  await screen.press('ctrl+r', 'ctrl+s');
  assert.match(await screen.frame(), /The terminal shows a menu, not its prompt\./);
  await screen.press('escape');
  await screen.click('Add the tide table');
  await screen.improve();
  await screen.press('ctrl+r');
  screen.link.answer('get-session-states', [{ sessionId: 's1', busy: true }]);
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /The CLI is working: wait for the turn to end, or insert it\./);
  screen.link.answer('get-session-states', () => {
    throw new Error('no states');
  });
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /no states/);
  // The session ended: what holds the text is said, and the window stays.
  screen.link.answer('get-session-states', []);
  await screen.press('ctrl+s');
  await screen.run(wait);
  assert.deepEqual(screen.typed(), []);
  assert.match(await screen.frame(), /Improve prompt/);
  await screen.destroy();
});

test('the rewrite of a working session says at once why it may not replace, and one that cannot be read leaves it to the press', async () => {
  const screen = await open({ 'get-session-states': [{ sessionId: 's1', busy: true }] });
  await screen.click('Add the tide table');
  await screen.improve();
  await screen.press('ctrl+r');
  assert.match(await screen.frame(), /The CLI is working: wait for the turn to end, or insert it\./);
  screen.link.answer('get-session-states', () => {
    throw new Error('no states');
  });
  await screen.press('ctrl+r');
  assert.match(await screen.frame(), /Nothing is sent: check it in the terminal/);
  await screen.destroy();
});

test('a dialog over the window leaves it as it was, and a new session id is followed', async () => {
  const screen = await open({ 'get-confirmations': [], 'read-session-tail': { entries: [] } });
  await screen.click('Add the tide table');
  await screen.improve();
  await screen.run(() => screen.link.emit('session-detected', 's1', 's9'));
  screen.link.answer('get-session-states', [{ sessionId: 's9', attention: true }]);
  await screen.press('ctrl+r');
  assert.equal(screen.link.callsOf('improve-prompt')[0]?.[0], 's9');
  await screen.press('tab', 'tab', 'tab', 'tab', 'tab', 'return');
  assert.match(await screen.frame(), /Is it still asking\?/);
  await screen.press('escape');
  assert.match(await screen.frame(), /Improve prompt[\s\S]*Better prompt/);
  assert.deepEqual(screen.typed(), []);
  await screen.destroy();
});

test('it is offered only for a CLI session the improver can take', async () => {
  const off = await open({ 'get-prompt-improver-settings': info({ enabled: false }) });
  await off.click('Add the tide table');
  assert.equal(off.offered(), undefined);
  await off.destroy();
  const plain = await open({ 'get-projects': [{ folder: 'f', projectPath: '/work/demo', sessions: [{ sessionId: 's1', name: 'Shell', type: 'terminal', projectPath: '/work/demo' }] }] });
  await plain.click('Shell');
  assert.equal(plain.offered(), undefined);
  await plain.destroy();
});

test('a session that does not say its CLI is Claude Code’s, and an empty box is only typed into', async () => {
  const bare = [{ folder: 'f', projectPath: '/work/demo', sessions: [{ sessionId: 's4', name: 'Bare', projectPath: '/work/demo' }] }];
  const screen = await open({ 'get-projects': bare, 'get-session-states': [{ sessionId: 's4' }] });
  await screen.click('Bare');
  await screen.improve();
  assert.match(await screen.frame(), /Bare · Claude Code · work\/demo[\s\S]*The terminal's prompt was empty: write the prompt here\./);
  await screen.type('fix it');
  await screen.press('ctrl+r', 'ctrl+s');
  assert.deepEqual(screen.link.callsOf('improve-prompt'), [['s4', 'fix it', { mode: 'recent', runtime: 'claude' }]]);
  assert.deepEqual(screen.typed(), ['Better prompt']);
  await screen.destroy();
});

test('a computer with no improver offers none, and a window with nothing in it draws nothing', async () => {
  const link = createFakeLink({}, { missing: ['improve-prompt'] });
  const front = IMPROVER[0]?.front ?? assert.fail('no front');
  const hosts = createHosts(link, 'x.y', {});
  const deps = { link, dialogs: hosts.dialogs.dialogs, store: createStore<Panel | null>(null), now: () => assert.fail('no read'), show: nothing };
  const screen = await renderInShell(
    <>
      {createElement(front, { target: {}, data: { projects: [], folders: [], live: {}, notices: { ready: new Set<string>(), attention: new Set<string>() }, confirmations: [], loading: false, error: null, reload: nothing } })}
      <ImproveBox deps={deps} close={nothing} />
    </>,
    hosts,
    { width: 60, height: 10 },
  );
  assert.doesNotMatch(await screen.frame(), /Improve prompt/);
  assert.equal(link.callsOf('get-prompt-improver-settings').length, 0);
  await screen.destroy();
});
