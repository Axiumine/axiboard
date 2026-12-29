// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Gives the views their shell (hooks.ts), the theme and the guard of the text fields.
import { useMemo, useState, type ReactNode } from 'react';
import type { Link } from '../link/link';
import type { Dialogs, Navigation } from './contract';
import { ShellContext, TypingContext, UnsavedContext, type Shell, type Typing } from './hooks';
import type { KeyStore } from './key-store';
import { ThemeContext, type Theme } from './theme';
import type { Unsaved } from './unsaved';

export interface ShellProviderProps {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly keys: KeyStore;
  /** False while a dialog or the palette has the keyboard. */
  readonly keysFree: boolean;
  readonly theme: Theme;
  readonly unsaved: Unsaved;
  readonly children: ReactNode;
}

export function ShellProvider({ link, dialogs, navigation, keys, keysFree, theme, unsaved, children }: ShellProviderProps): ReactNode {
  const [typing] = useState<Typing>(() => ({ count: 0 }));
  const shell = useMemo<Shell>(() => ({ link, dialogs, navigation, keysFree, showKeys: keys.showKeys }), [link, dialogs, navigation, keys, keysFree]);
  return (
    <ThemeContext.Provider value={theme}>
      <TypingContext.Provider value={typing}>
        <UnsavedContext.Provider value={unsaved}>
          <ShellContext.Provider value={shell}>{children}</ShellContext.Provider>
        </UnsavedContext.Provider>
      </TypingContext.Provider>
    </ThemeContext.Provider>
  );
}
