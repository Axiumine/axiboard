// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The live terminal and its split as the shell keeps them, over a made-up computer: what the tests of the panes draw.
import assert from 'node:assert/strict';
import { createElement, type ReactNode } from 'react';
import type { ViewTarget } from '../../../src/ui/contract';
import { keyOf } from '../../../src/ui/navigation';
import { createShellStores } from '../../../src/ui/shell-stores';
import { useStore } from '../../../src/ui/store';
import { useSessionRename } from '../../../src/ui/use-places';
import { VIEWS } from '../../../src/views/terminal/index';
import { createFakeLink, type Answers, type FakeLink } from '../../support/fake-link';
import type { Screen } from '../../support/harness';
import { createHosts, renderInShell, type Hosts, type Rendered } from '../../support/render-view';

const FOLDER = '/work/app';
const session = (sessionId: string, name: string, extra: object = {}) => ({ sessionId, name, projectPath: FOLDER, projectId: 'p', runtime: 'claude', ...extra });
const FOLDERS = [{ folder: '-work-app', projectPath: FOLDER, sessions: [session('s1', 'Tide table'), session('s2', 'Map zoom', { runtime: 'codex' }), session('s3', 'Third one'), session('s4', 'Loose notes', { projectId: null })] }];
const CLIS = [
  { id: 'claude', label: 'Claude Code', enabled: true },
  { id: 'codex', label: 'Codex', enabled: true },
  { id: 'opencode', label: 'OpenCode', enabled: false },
];
const PROJECTS = [{ id: 'p', name: 'app', root: FOLDER, status: 'active', folders: [{ path: '/work/docs', mode: 'in-place' }], tracks: [] }];
const STATES = [{ sessionId: 's1' }, { sessionId: 's2' }, { sessionId: 's3' }, { sessionId: 'gone', exited: true }];
const TARGET: ViewTarget = { sessionId: 's1', projectId: 'p', folder: FOLDER };

function fake(extra: Answers = {}): FakeLink {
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
    'get-projects': FOLDERS,
    'get-session-states': STATES,
    'get-harnesses': CLIS,
    'get-project-tree': { projects: PROJECTS },
    'launch-session': { sessionId: 't1' },
    ...extra,
  });
  return link;
}

const view = VIEWS[0] ?? assert.fail('no terminal view');

/** The shell's part with no terminal view on screen: a renamed session is followed all the same. */
function NoPane({ hosts }: Readonly<{ hosts: Hosts }>): null {
  useSessionRename({ navigation: hosts.navigation, ...hosts.stores });
  return null;
}

/** The view as the shell keeps it: drawn for where the navigation is. */
function Routed({ hosts }: Readonly<{ hosts: Hosts }>): ReactNode {
  const { top } = useStore(hosts.navigation.places);
  return (
    <>
      <NoPane hosts={hosts} />
      {top.viewId === view.id ? createElement(view.component, { key: keyOf(top), target: top.target, focused: true }) : <text>{top.viewId}</text>}
    </>
  );
}

interface Panes extends Rendered {
  readonly link: FakeLink;
  readonly offered: () => string[];
  readonly command: (id: string) => Promise<void>;
  /** The session that got the last keys. */
  readonly typedIn: () => Promise<unknown>;
  /** The columns a session's program was last given. */
  readonly columns: (sessionId: string) => unknown;
}

/** The screens a test has up: each file takes them down after each test. */
const shown = new Set<Screen>();

async function destroyShown(): Promise<void> {
  for (const screen of shown) await screen.destroy();
  shown.clear();
}

/** `stores` is what outlives a view: the saved layouts among the preferences. */
async function show({ link = fake(), stores = createShellStores(null), width = 100, target = TARGET } = {}): Promise<Panes> {
  const hosts = { ...createHosts(link, view.id, target), stores };
  const screen = await renderInShell(<Routed hosts={hosts} />, hosts, { width, height: 24 });
  shown.add(screen);
  const offered = () => stores.commands.offered.get().flat();
  return {
    ...screen,
    link,
    // What each terminal offers of its own (find, scroll, links, panel) is another test's.
    offered: () => offered().flatMap((command) => (command.id.startsWith('terminal-') || command.id.startsWith('scroll-') ? [] : [command.id])),
    command: (id) =>
      screen.run(() =>
        offered()
          .find((command) => command.id === id)
          ?.run(),
      ),
    typedIn: async () => {
      await screen.type('k');
      return link.callsOf('terminal-input').at(-1)?.[0];
    },
    columns: (sessionId) => link.callsOf('fit-terminal').findLast(([id]) => id === sessionId)?.[1],
  };
}

async function split(screen: Panes, command: string, name: string): Promise<void> {
  await screen.command(command);
  await screen.type(name);
  await screen.press('return');
}

export { FOLDER, TARGET, fake, view, NoPane, shown, destroyShown, show, split };
export type { Panes };
