// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// kit.ts — what everything on a board works with, handed down as one thing.
import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import type { WorkboardHost } from '../host';
import type { Engine } from './engine/engine';
import type { BoardStore } from './model/store';
import type { Ui, UiState } from './session/state';
import type { Assets } from './session/assets';

export interface Kit {
  projectId: string;
  host: WorkboardHost;
  store: BoardStore;
  engine: Engine;
  ui: Ui;
  assets: Assets;
  /** Takes the keys back to the board. */
  focus: () => void;
}

export const KitContext = createContext<Kit | null>(null);

export function useKit(): Kit {
  const kit = useContext(KitContext);
  if (!kit) throw new Error('A part of the board is drawn outside a board.');
  return kit;
}

export const useUi = <T>(pick: (state: UiState) => T): T => useStore(useKit().ui, pick);
