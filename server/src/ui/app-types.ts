// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the interface is started with.
import type { Link } from '../link/link';
import type { ViewDefinition } from './contract';
import type { DialogHost } from './dialog-store';
import type { KeyStore } from './key-store';
import type { NavigationHost } from './navigation';

export interface AppHosts {
  readonly dialogs: DialogHost;
  readonly navigation: NavigationHost;
  readonly keys: KeyStore;
}

export interface AppProps {
  readonly link: Link;
  readonly views: readonly ViewDefinition[];
  readonly prefixKey: string;
  /** Keeps the prefix the user chose for the next start. */
  readonly savePrefix: (key: string) => void;
  /** Stops the engine and ends the program. */
  readonly quit: () => void;
  readonly hosts?: AppHosts;
}
