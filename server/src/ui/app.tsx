// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminal interface: the engine, the dialogs, the places and the keys, and the workspace they are drawn in.
import { useSelectionHandler, useRenderer } from '@opentui/react';
import { useState, type ReactNode } from 'react';
import type { UpdateNotice } from '../engine/updates';
import { AnswerLayer } from './answer-layer';
import type { AppHosts, AppProps } from './app-types';
import type { ViewDefinition } from './contract';
import { DialogLayer } from './dialog-layer';
import { createDialogHost } from './dialog-store';
import { createKeyStore } from './key-store';
import { createNavigationHost } from './navigation';
import { ShellProvider } from './shell-provider';
import { createShellStores, type ShellStores } from './shell-stores';
import { createStore, useStore } from './store';
import { offeredViews, viewsFirst } from './tabs-model';
import { themeOf, type Theme } from './theme';
import { createUnsaved, leaving } from './unsaved';
import { Workspace } from './workspace';

export function createAppHosts(views: readonly ViewDefinition[], stores: ShellStores = createShellStores(null)): AppHosts {
  const dialogs = createDialogHost();
  const unsaved = createUnsaved();
  return {
    ...stores,
    dialogs,
    unsaved,
    navigation: createNavigationHost({ viewId: viewsFirst(views), target: {} }, (go) => leaving(unsaved, dialogs.dialogs, go)),
    keys: createKeyStore(),
    update: createStore<UpdateNotice | null>(null),
  };
}

/** Each part of the screen that takes keys listens for them: many listeners are no leak here. */
function useManyKeys(): void {
  const renderer = useRenderer();
  useState(() => renderer.keyInput.setMaxListeners(Number.POSITIVE_INFINITY));
}

/** Copies what the user selects with the mouse, as a terminal does by itself when no program has the mouse. */
function useCopyOnSelect(): void {
  const renderer = useRenderer();
  useSelectionHandler((selection) => {
    const text = selection.getSelectedText();
    if (text) renderer.copyToClipboardOSC52(text);
  });
}

export type { AppHosts, AppProps } from './app-types';

export function App(props: AppProps): ReactNode {
  const { link } = props;
  const [views] = useState(() => offeredViews(props.views, (method) => link.has(method)));
  const { hosts } = props;
  const [theme, setTheme] = useState<Theme>(() => themeOf(undefined));
  const [palette, setPalette] = useState(false);
  const boxed = useStore(hosts.waiting.box) !== null;
  const asked = useStore(hosts.dialogs.asked).length > 0 || boxed;
  useCopyOnSelect();
  useManyKeys();
  return (
    <ShellProvider link={link} dialogs={hosts.dialogs.dialogs} navigation={hosts.navigation.navigation} keys={hosts.keys} unsaved={hosts.unsaved} stores={hosts} keysFree={!asked && !palette} theme={theme}>
      <Workspace {...props} views={views} hosts={hosts} onTheme={setTheme} palette={palette} setPalette={setPalette} asked={asked} />
      <AnswerLayer waiting={hosts.waiting} dialogs={hosts.dialogs} />
      <DialogLayer host={hosts.dialogs} />
    </ShellProvider>
  );
}
