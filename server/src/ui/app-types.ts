// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the interface is started with.
import type { UpdateNotice } from '../engine/updates';
import type { Link } from '../link/link';
import type { WindowAsk } from '../link/window-wire';
import type { ViewDefinition } from './contract';
import type { DialogHost } from './dialog-store';
import type { KeyStore } from './key-store';
import type { NavigationHost } from './navigation';
import type { ShellStores } from './shell-stores';
import type { Store } from './store';
import type { Unsaved } from './unsaved';

export interface AppHosts extends ShellStores {
  readonly dialogs: DialogHost;
  readonly navigation: NavigationHost;
  readonly keys: KeyStore;
  /** The newer version that is out, once the engine's watch finds one. */
  readonly update: Store<UpdateNotice | null>;
  /** What the views hold that is not saved. */
  readonly unsaved: Unsaved;
  /** The second window that asks to be let in (window-ask.tsx). */
  readonly windows: Store<WindowAsk | null>;
}

export interface AppProps {
  readonly link: Link;
  readonly views: readonly ViewDefinition[];
  /** Stops the engine and ends the program. */
  readonly quit: () => void;
  readonly hosts: AppHosts;
}
