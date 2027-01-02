// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the program that hosts the interface gives a view, beside the engine (run.tsx): where its data folder is, and how
// an alert reaches the terminal, for a view that tries one.
import { createContext, useContext } from 'react';
import type { Alert } from '../link/link';

interface Host {
  readonly dataDir: string;
  /** Shows an alert as one of the engine's is shown (alerts.ts). */
  readonly ring: (alert: Alert) => void;
  /** The key that the tmux around the program takes first, as prefix.ts names keys (prefix.ts). */
  readonly outerKey?: string | null | undefined;
}

export const HostContext = createContext<Host>({ dataDir: '', ring: () => undefined });

export const useHost = (): Host => useContext(HostContext);
