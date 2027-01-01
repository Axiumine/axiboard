// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Gives the views their shell (hooks.ts), the theme and the guard of the text fields.
import { useMemo, useState, type ReactNode } from 'react';
import type { Link } from '../link/link';
import { CommandsContext } from './command-registry';
import type { Dialogs, Navigation } from './contract';
import { DraftsContext } from './drafts';
import { ShellContext, TypingContext, UnsavedContext, type Shell, type Typing } from './hooks';
import type { KeyStore } from './key-store';
import { PreferencesContext } from './preferences';
import { HearsTyping } from './prepared';
import type { ShellStores } from './shell-stores';
import { ThemeContext, type Theme } from './theme';
import type { Unsaved } from './unsaved';
import { WaitingContext } from './waiting';

export interface ShellProviderProps {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly keys: KeyStore;
  /** False while a dialog or the palette has the keyboard. */
  readonly keysFree: boolean;
  readonly theme: Theme;
  readonly unsaved: Unsaved;
  /** The preferences, the drafts and the commands (shell-stores.ts). */
  readonly stores: ShellStores;
  readonly children: ReactNode;
}

export function ShellProvider({ link, dialogs, navigation, keys, keysFree, theme, unsaved, stores, children }: ShellProviderProps): ReactNode {
  const { preferences, drafts, commands, waiting } = stores;
  const [typing] = useState<Typing>(() => ({ count: 0 }));
  const shell = useMemo<Shell>(() => ({ link, dialogs, navigation, keysFree, showKeys: keys.showKeys }), [link, dialogs, navigation, keys, keysFree]);
  return (
    <ThemeContext.Provider value={theme}>
      <TypingContext.Provider value={typing}>
        <UnsavedContext.Provider value={unsaved}>
          <PreferencesContext.Provider value={preferences}>
            <DraftsContext.Provider value={drafts}>
              <CommandsContext.Provider value={commands}>
                <WaitingContext.Provider value={waiting}>
                  <ShellContext.Provider value={shell}>
                    <HearsTyping>{children}</HearsTyping>
                  </ShellContext.Provider>
                </WaitingContext.Provider>
              </CommandsContext.Provider>
            </DraftsContext.Provider>
          </PreferencesContext.Provider>
        </UnsavedContext.Provider>
      </TypingContext.Provider>
    </ThemeContext.Provider>
  );
}
