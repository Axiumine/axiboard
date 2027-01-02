// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the voice does over every view: its command and its key, the sign in the status line, and the answer to each
// command of the app the engine asks for.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { App, createAppHosts } from '../../src/ui/app';
import { useCommands } from '../../src/ui/command-registry';
import type { ViewDefinition } from '../../src/ui/contract';
import { signOf } from '../../src/views/voice/front';
import { VIEWS as VOICE } from '../../src/views/voice/index';
import { createDemoLink } from '../support/demo-data';
import { draw } from '../support/harness';
import { board, plan, turn, wait } from './voice-fixtures';

const Nothing = (): null => null;
const improved: string[] = [];

/** "Improve prompt", offered as the improver offers it. */
function Improver(): null {
  useCommands([{ id: 'improve-prompt', label: 'Improve prompt', group: 'Session', run: () => improved.push('run') }]);
  return null;
}

const VIEWS: readonly ViewDefinition[] = [{ id: 'sessions.list', title: 'Sessions', scope: 'app', component: Nothing }, { id: 'terminal.live', title: 'Terminal', scope: 'session', component: Nothing, front: Improver }, ...VOICE];

async function open(more: { turns?: unknown; second?: boolean } = {}) {
  const demo = createDemoLink();
  demo.answer('get-voice-turns', more.turns ?? []);
  demo.answer('get-voice-board', null);
  demo.answer('answer-app-command', undefined);
  const link = more.second ? Object.assign(demo, { second: true }) : demo;
  const hosts = createAppHosts(VIEWS);
  const screen = await draw(<App link={link} views={VIEWS} hosts={hosts} quit={() => undefined} />, { width: 120, height: 34 });
  const offered = () => hosts.commands.offered.get().flat();
  const place = () => hosts.navigation.places.get().top;
  return { ...screen, link, hosts, offered, place };
}

test('the prefix then y opens the voice, which keeps where the user was', async () => {
  const shell = await open();
  await shell.run(() => shell.hosts.navigation.navigation.open('sessions.list', { projectId: 'p9' }));
  await shell.press('ctrl+]', 'y');
  assert.deepEqual([shell.place().viewId, shell.place().target.projectId], ['voice.main', 'p9']);
  assert.match(await shell.frame(), /Tell Axiboard what to do/);
  await shell.destroy();
});

test('a sign stands in the status line while the voice waits for the user, and a click opens it', async () => {
  const shell = await open({ turns: [turn(1, { state: 'asks' })] });
  assert.match(await shell.frame(), /Voice asks/);
  await shell.click('Voice asks');
  assert.equal(shell.place().viewId, 'voice.main');
  assert.doesNotMatch(await shell.frame(), /Voice asks/);
  await shell.destroy();
});

test('what the sign says', () => {
  assert.equal(signOf([], null), null);
  assert.equal(signOf([turn(1)], null), null);
  assert.equal(signOf([turn(1, { state: 'working' })], board({ plan: null })), null);
  assert.equal(signOf([turn(1, { state: 'failed' })], null), 'Voice: not done');
  assert.equal(signOf([turn(1, { state: 'unknown' })], null), 'Voice: not understood');
  assert.equal(signOf([], board()), 'Voice: a plan waits');
  assert.equal(signOf([], board({ plan: plan({ state: 'paused' }) })), 'Voice: a plan waits');
  assert.equal(signOf([], board({ plan: plan({ state: 'done' }), problem: 'no answer' })), 'Voice: a problem');
});

test('a command of the app is done on what is in front, and answered', async () => {
  const shell = await open();
  const asked = async (id: number, command: Record<string, unknown>): Promise<void> => {
    await shell.run(() => shell.link.emit('app-command-asked', id, command));
    await wait(shell, 50);
  };
  await asked(1, { kind: 'command', id: 'voice', until: Date.now() + 1000 });
  assert.equal(shell.place().viewId, 'voice.main');
  await asked(2, { kind: 'command', id: 'voice', until: Date.now() - 1 });
  await asked(3, { kind: 'session', sessionId: 'nobody', until: Date.now() + 1000 });
  await shell.run(() => void shell.hosts.dialogs.dialogs.confirm({ title: 'Something else', text: 'Sure?' }));
  await asked(4, { kind: 'command', id: 'voice', until: Date.now() + 1000 });
  await shell.run(() => shell.link.emit('app-command-asked', 'five', {}));
  assert.deepEqual(shell.link.callsOf('answer-app-command'), [
    [1, true],
    [2, false],
    [3, false],
    [4, false],
  ]);
  await shell.destroy();
});

test('the prompt improver waits for the terminal, and runs after a moment when no prompt can be read', async () => {
  const shell = await open();
  await shell.run(() => shell.hosts.navigation.navigation.open('terminal.live', { sessionId: 's1' }));
  await shell.run(() => shell.link.emit('app-command-asked', 1, { kind: 'command', id: 'improve-prompt', until: Date.now() + 1000 }));
  await wait(shell, 900);
  assert.deepEqual([improved, shell.link.callsOf('answer-app-command')], [['run'], [[1, true]]]);
  await shell.destroy();
});

test('a command that fails is answered as not done, whether or not the answer is taken', async () => {
  const shell = await open();
  const gone = () => {
    throw new Error('gone');
  };
  shell.link.answer('get-project-tree', gone);
  shell.link.answer('answer-app-command', gone);
  await shell.run(() => shell.link.emit('app-command-asked', 1, { kind: 'file', projectId: 'harbor', folder: '/x', path: 'a', until: Date.now() + 1000 }));
  await wait(shell, 50);
  assert.deepEqual(shell.link.callsOf('answer-app-command'), [[1, false]]);
  await shell.destroy();
});

test('a second window has no command of the voice and no sign', async () => {
  const shell = await open({ turns: [turn(1, { state: 'asks' })], second: true });
  assert.equal(
    shell.offered().some((one) => one.id === 'voice'),
    false,
  );
  assert.doesNotMatch(await shell.frame(), /Voice asks/);
  assert.deepEqual(shell.link.callsOf('get-voice-turns'), []);
  await shell.destroy();
});
