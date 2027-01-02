// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line on work with nobody at the computer, where it is created: Claude in a mode that asks stops at the first question
// and waits. It follows the mode the session really gets: the agent's when it has one, else the folder's or the task's.
import type { ReactElement } from 'react';
import { askingModeNote, type StartAsked } from '../../../../shared/src/start-permissions';

interface AskingModeNoteProps extends StartAsked {
  /** Where another mode is chosen, when it is not the agent's. */
  hint: string;
}

export function AskingModeNote({ hint, ...start }: Readonly<AskingModeNoteProps>): ReactElement | null {
  const note = askingModeNote(start, hint);
  return note === null ? null : <div className="settings-notice asking-mode">{note}</div>;
}
