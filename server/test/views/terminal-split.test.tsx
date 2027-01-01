// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The edges of a split and of a live terminal: what is split like a plain terminal or a session no list holds, a session
// that runs again, and a command kept after its terminal went.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useState, type ReactNode } from 'react';
import type { ViewTarget } from '../../src/ui/contract';
import { VIEWS } from '../../src/views/terminal/index';
import { rememberLaunch } from '../../src/views/terminal/launch-memory';
import { SessionTerminal } from '../../src/views/terminal/session-terminal';
import { createFakeLink, type FakeLink } from '../support/fake-link';
import type { Screen } from '../support/harness';
import { createHosts, renderInShell, renderView, type Rendered } from '../support/render-view';

const FOLDER = '/work/app';
const SHELL = { sessionId: 's5', name: 'Shell', projectPath: FOLDER, projectId: 'p', type: 'terminal' };

function fake(): FakeLink {
  const link: FakeLink = createFakeLink({
    'fit-terminal': { cols: 80, rows: 24 },
    'attach-terminal': (id: unknown) => {
      link.emit('terminal-reset', id, `ready ${String(id)}> `, 0, null);
      return { seq: 0 };
    },
    'terminal-input': true,
    'detach-terminal': true,
    'unfit-terminal': null,
    'set-viewing': true,
    'get-projects': [{ folder: '-work-app', projectPath: FOLDER, sessions: [SHELL] }],
    'get-session-states': [],
    'get-harnesses': [{ id: 'claude', label: 'Claude Code', enabled: true }],
    'get-project-tree': { projects: [] },
    'launch-session': { sessionId: 't1' },
  });
  return link;
}

const view = VIEWS[0] ?? assert.fail('no terminal view');

const shown = new Set<Screen>();
afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
});

const offered = (screen: Rendered, id: string) =>
  screen.hosts.stores.commands.offered
    .get()
    .flat()
    .find((one) => one.id === id) ?? assert.fail(id);

async function show(link: FakeLink, target: ViewTarget): Promise<Rendered> {
  const screen = await renderView(view, target, link, { width: 100, height: 24 });
  shown.add(screen);
  return screen;
}

async function split(screen: Rendered, name: string): Promise<void> {
  await screen.run(() => offered(screen, 'split-right').run());
  await screen.type(name);
  await screen.press('return');
}

test('a split like a plain terminal is another terminal, with none of the options of a CLI', async () => {
  const link = fake();
  const screen = await show(link, { sessionId: 's5', projectId: 'p', folder: FOLDER });
  rememberLaunch(screen.hosts.stores.preferences, 's5', { model: 'opus' });
  await split(screen, 'Like this session');
  assert.deepEqual(link.callsOf('launch-session'), [[{ mode: 'new', projectPath: FOLDER, projectId: 'p', runtime: 'terminal' }]]);
});

test('a session no list holds, with no folder, is split as Claude Code, and the form is given no folder', async () => {
  const link = fake();
  const screen = await show(link, { sessionId: 's9' });
  await split(screen, 'Like this session');
  assert.deepEqual(link.callsOf('launch-session'), [[{ mode: 'new', projectPath: undefined, runtime: 'claude' }]]);
  await split(screen, 'Claude Code, configure');
  const { viewId, target } = screen.place();
  assert.equal(viewId, 'sessions.new');
  assert.equal(target.folder, undefined);
  assert.deepEqual(target.focusOn, { runtime: 'claude', beside: 's9', side: 'right', options: JSON.stringify({ worktree: false }) });
});

test('an ended session is attached again only once its state says it runs', async () => {
  const link = fake();
  const hosts = createHosts(link, view.id, { sessionId: 's1' });
  const screen = await renderInShell(<SessionTerminal sessionId="s1" front focused onPress={() => undefined} onResumed={() => undefined} />, hosts, { width: 80, height: 12 });
  shown.add(screen);
  await screen.run(() => link.emit('process-exited', 's1', 0));
  // No list, then a session that is still over.
  for (const states of [null, [{ sessionId: 's1', exited: true }]]) {
    link.answer('get-session-states', states);
    await screen.run(() => link.emit('projects-changed'));
    assert.match(await screen.frame(), /not running/);
  }
  assert.equal(link.callsOf('attach-terminal').length, 1);
  link.answer('get-session-states', [{ sessionId: 's1' }]);
  await screen.run(() => link.emit('projects-changed'));
  assert.equal(link.callsOf('attach-terminal').length, 2);
});

function Removable(): ReactNode {
  const [there, setThere] = useState(true);
  return (
    <box flexDirection="column" width="100%" height="100%">
      {there ? <SessionTerminal sessionId="s1" front focused onPress={() => undefined} onResumed={() => undefined} /> : null}
      <box height={1} flexShrink={0} onMouseDown={() => setThere(false)}>
        <text>take it away</text>
      </box>
    </box>
  );
}

test('a command the palette still holds does nothing once its terminal went', async () => {
  const link = fake();
  const screen = await renderInShell(<Removable />, createHosts(link, view.id, { sessionId: 's1' }), { width: 80, height: 12 });
  shown.add(screen);
  const kept = [offered(screen, 'terminal-find'), offered(screen, 'scroll-page-up')];
  await screen.click('take it away');
  await screen.run(() => kept.forEach((command) => command.run()));
  assert.doesNotMatch(await screen.frame(), /Find|History|ready/);
});
