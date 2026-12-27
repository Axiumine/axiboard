// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An Overview being composed, as its components use it: how it is now, and what can be done to it (edit-store.ts).
import { useMemo, useSyncExternalStore } from 'react';
import type { Direction, EditScope, Items, StartFrom } from '../../../../../shared/src/overview/edit';
import type { EditState } from '../../../../../shared/src/overview/edit-store';
import { leaveEdit } from './leave';
import { closeEdit, saveAndClose, type OpenEdit } from './open-edits';

interface EditActions {
  add: (id: string) => void;
  remove: (id: string) => void;
  /** One step with an arrow. */
  nudge: (id: string, to: Direction) => void;
  resize: (id: string, w: number, h: number) => void;
  undo: () => void;
  redo: () => void;
  start: (from: StartFrom) => void;
  setScope: (scope: EditScope) => void;
  /** Saves and ends the edit; when it cannot, the edit goes on and says why. Pressed twice, it saves once. */
  save: () => void;
  /** Ends the edit with everything as it was, after asking when something changed. */
  cancel: () => void;
  /** The two answers when another layout was saved meanwhile, and going back without one. */
  loadFound: () => void;
  keepMine: () => void;
  closeFound: () => void;
}

export type EditNow = EditState & EditActions & { items: Items; scope: EditScope };

function actionsOf(open: OpenEdit): EditActions {
  const { store } = open;
  return {
    add: (id) => {
      store.add(id);
    },
    remove: (id) => {
      store.remove(id);
    },
    nudge: (id, to) => {
      store.nudge(id, to);
    },
    resize: (id, w, h) => {
      store.resize(id, w, h);
    },
    undo: () => {
      store.undo();
    },
    redo: () => {
      store.redo();
    },
    start: (from) => {
      store.startFrom(from);
    },
    setScope: (scope) => {
      store.setScope(scope);
    },
    save: () => {
      void saveAndClose(open);
    },
    cancel: () => {
      void leaveEdit(open).then((left) => {
        if (left) closeEdit(open);
      });
    },
    loadFound: () => {
      store.loadFound();
    },
    keepMine: () => {
      void saveAndClose(open, () => store.keepMine());
    },
    closeFound: () => {
      store.closeFound();
    },
  };
}

export function useEdit(open: OpenEdit): EditNow {
  const { store } = open;
  const state = useSyncExternalStore(store.subscribe, store.state, store.state);
  const actions = useMemo(() => actionsOf(open), [open]);
  return { ...state, ...actions, items: state.edit.items, scope: state.edit.scope };
}
