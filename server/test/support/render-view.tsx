// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One view with its shell and no engine: a fake link, real dialogs and navigation.
import { createElement, type ReactNode } from 'react';
import type { ViewDefinition, ViewTarget } from '../../src/ui/contract';
import { DialogLayer } from '../../src/ui/dialog-layer';
import { createDialogHost, type DialogHost } from '../../src/ui/dialog-store';
import { createKeyStore, hintsOf, type Hint, type KeyStore } from '../../src/ui/key-store';
import { createNavigationHost, type NavigationHost, type Place } from '../../src/ui/navigation';
import { ShellProvider } from '../../src/ui/shell-provider';
import { createShellStores, type ShellStores } from '../../src/ui/shell-stores';
import { useStore } from '../../src/ui/store';
import { themeOf, type Theme } from '../../src/ui/theme';
import { createUnsaved, leaving, type Unsaved } from '../../src/ui/unsaved';
import type { FakeLink } from './fake-link';
import { draw, type Screen, type ScreenOptions } from './harness';

export interface RenderOptions extends ScreenOptions {
  readonly focused?: boolean;
  readonly theme?: Theme;
}

export interface Hosts {
  readonly link: FakeLink;
  readonly dialogs: DialogHost;
  readonly navigation: NavigationHost;
  readonly keys: KeyStore;
  readonly theme: Theme;
  /** What the view holds that is not saved (unsavedOf). */
  readonly unsaved: Unsaved;
  /** The preferences, the drafts and the commands, all in memory. */
  readonly stores: ShellStores;
}

export interface Rendered extends Screen {
  readonly hosts: Hosts;
  /** The place on top: where the view asked to go. */
  readonly place: () => Place;
  /** What the status line would say. */
  readonly hints: () => Hint[];
}

/** The shell around anything, with the dialogs drawn over it. */
export function Around({ hosts, children }: Readonly<{ hosts: Hosts; children: ReactNode }>): ReactNode {
  const { link, dialogs, navigation, keys, theme, unsaved, stores } = hosts;
  const asked = useStore(dialogs.asked);
  return (
    <ShellProvider link={link} dialogs={dialogs.dialogs} navigation={navigation.navigation} keys={keys} unsaved={unsaved} stores={stores} keysFree={asked.length === 0} theme={theme}>
      <box width="100%" height="100%" flexDirection="column">
        {children}
      </box>
      <DialogLayer host={dialogs} />
    </ShellProvider>
  );
}

export function createHosts(link: FakeLink, viewId: string, target: ViewTarget, theme: Theme = themeOf('axiboard')): Hosts {
  const dialogs = createDialogHost();
  const unsaved = createUnsaved();
  const navigation = createNavigationHost({ viewId, target }, (go) => leaving(unsaved, dialogs.dialogs, go));
  return { link, dialogs, navigation, keys: createKeyStore(), theme, unsaved, stores: createShellStores(null) };
}

/** Draws any node inside the shell, for a shared component. */
export async function renderInShell(node: ReactNode, hosts: Hosts, options: ScreenOptions = {}): Promise<Rendered> {
  const screen = await draw(<Around hosts={hosts}>{node}</Around>, options);
  return {
    ...screen,
    hosts,
    // Where it is, and not how it came there.
    place: () => {
      const { viewId, target } = hosts.navigation.places.get().top;
      return { viewId, target };
    },
    hints: () => hintsOf(hosts.keys.shown.get()),
  };
}

export async function renderView(definition: ViewDefinition, target: ViewTarget, link: FakeLink, options: RenderOptions = {}): Promise<Rendered> {
  const { focused = true, theme, ...size } = options;
  const View = definition.component;
  const hosts = createHosts(link, definition.id, target, theme);
  return renderInShell(createElement(View, { target, focused }), hosts, size);
}
