// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command Ask an agent, from the palette and its shortcut: the dialog, with the text selected now.
import { currentSelection } from './ActionsTab-run';
import { canAsk, openAskDialog } from './ask-dialog';

export function askFromHere(): boolean {
  if (!canAsk()) return false;
  const selection = currentSelection();
  void openAskDialog(selection.trim() ? { selection } : {});
  return true;
}
