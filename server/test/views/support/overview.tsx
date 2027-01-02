// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the Session Overview share: its engine, made up, and its views drawn as the shell draws them.
import { createElement, type ReactNode } from 'react';
import { isList } from '@axiboard/shared/is-record';
import type { ViewTarget } from '../../../src/ui/contract';
import { keyOf } from '../../../src/ui/navigation';
import { createShellStores } from '../../../src/ui/shell-stores';
import { createStore, useStore, type Store } from '../../../src/ui/store';
import { useSessionRename } from '../../../src/ui/use-places';
import { OverviewFront } from '../../../src/views/session-overview/front';
import { VIEWS } from '../../../src/views/session-overview/index';
import { DEFAULT_PAGE, prefsOf, type PagePrefs } from '../../../src/views/session-overview/prefs';
import { createDemoLink } from '../../support/demo-data';
import type { FakeLink } from '../../support/fake-link';
import { APART_MS, pass, type Screen } from '../../support/harness';
import { createHosts, renderInShell, type Hosts, type Rendered } from '../../support/render-view';
import { viewIn } from './pick';

export const all = viewIn(VIEWS, 'session-overview.all');
export const cards = viewIn(VIEWS, 'session-overview.cards');

const NOW = new Date().toISOString();
export const closed = (sessionId: string, name: string, extra: object = {}) => ({ sessionId, name, projectId: 'notes', projectPath: '/work/field-notes', modified: NOW, messageCount: 2, ...extra });
const OPEN = [
  { sessionId: 's1', name: 'Add the tide table', projectId: 'harbor', projectPath: '/work/harbor-app', runtime: 'claude', modified: NOW },
  { sessionId: 's2', name: 'Fix the map zoom', projectId: 'harbor', projectPath: '/work/harbor-app', runtime: 'codex', modified: NOW },
];
export const FOLDERS = [
  { folder: 'h', projectPath: '/work/harbor-app', sessions: OPEN },
  { folder: 'n', projectPath: '/work/field-notes', sessions: [closed('s3', 'Export to Markdown', { slug: 'export' }), closed('s4', 'Older export', { slug: 'export', modified: '2020-01-01T00:00:00Z' }), closed('s5', 'Loose notes')] },
];

export function engine(): FakeLink {
  const link = createDemoLink();
  link.answer('get-projects', FOLDERS);
  link.answer('get-sessions-later', { isOn: false, bySession: {} });
  link.answer('get-session-pull-requests', { bySession: {} });
  link.answer('get-changed-sessions', []);
  link.answer('list-pending-diffs', []);
  link.answer('get-harnesses', [{ id: 'claude', label: 'Claude Code', enabled: true }]);
  link.answer('get-session-previews', (ids: unknown) => Object.fromEntries((isList(ids) ? ids : []).map((id) => [String(id), 'The last words said'])));
  link.answer('stop-session', null);
  link.answer('launch-session', { sessionId: 's3' });
  link.answer('search-sessions', []);
  return link;
}

const shown = new Set<Screen>();

/** For the `afterEach` of a test file. */
export async function closeScreens(): Promise<void> {
  for (const screen of shown) await screen.destroy();
  shown.clear();
}

/** A screen to close with the others. */
export function toClose<T extends Screen>(screen: T): T {
  shown.add(screen);
  return screen;
}

function Renamed({ hosts }: Readonly<{ hosts: Hosts }>): null {
  useSessionRename({ navigation: hosts.navigation, ...hosts.stores });
  return null;
}

/** The view as the shell keeps it: drawn for where the navigation is, beside what is offered whatever view is on screen. */
function Routed({ hosts, focus }: Readonly<{ hosts: Hosts; focus: Store<boolean> }>): ReactNode {
  const { top } = useStore(hosts.navigation.places);
  const focused = useStore(focus);
  const view = VIEWS.find((one) => one.id === top.viewId);
  return (
    <>
      <Renamed hosts={hosts} />
      <OverviewFront target={top.target} />
      {view ? createElement(view.component, { key: keyOf(top), target: top.target, focused }) : <text>{`went to ${top.viewId}`}</text>}
    </>
  );
}

export interface Overview extends Rendered {
  readonly link: FakeLink;
  readonly offered: () => string[];
  readonly command: (id: string) => Promise<void>;
  /** The session that got the last keys. */
  readonly typedIn: () => Promise<unknown>;
  /** False when the side bar takes the keyboard from the view. */
  readonly focus: (has: boolean) => Promise<void>;
  readonly change: (prefs: Partial<PagePrefs>, scope?: string) => Promise<void>;
}

interface Options {
  readonly link?: FakeLink;
  readonly viewId?: string;
  readonly target?: ViewTarget;
  readonly width?: number;
  readonly height?: number;
  readonly prefs?: Partial<PagePrefs>;
}

export async function show({ link = engine(), viewId = all.id, target = {}, width = 100, height = 30, prefs }: Options = {}): Promise<Overview> {
  const hosts = { ...createHosts(link, viewId, target), stores: createShellStores(null) };
  if (prefs) hosts.stores.preferences.set(prefsOf('all'), { ...DEFAULT_PAGE, ...prefs });
  const focus = createStore(true);
  const screen = toClose(await renderInShell(<Routed hosts={hosts} focus={focus} />, hosts, { width, height }));
  const offered = () => hosts.stores.commands.offered.get().flat();
  const command = (id: string) =>
    screen.run(() =>
      offered()
        .find((one) => one.id === id)
        ?.run(),
    );
  return {
    ...screen,
    link,
    offered: () => offered().map((one) => one.id),
    command,
    focus: (has) => screen.run(() => focus.set(() => has)),
    typedIn: async () => {
      // An arrow opens a card that waits for an answer, whatever brought the keyboard there; then a digit.
      pass(APART_MS);
      await screen.press('up');
      await screen.type('1');
      return link.callsOf('terminal-input').at(-1)?.[0];
    },
    change: (next, scope = 'all') => screen.run(() => hosts.stores.preferences.set(prefsOf(scope), { ...hosts.stores.preferences.get(prefsOf(scope)), ...next })),
  };
}

export const withClosed: Partial<PagePrefs> = { view: { ...DEFAULT_PAGE.view, includeClosed: true } };
