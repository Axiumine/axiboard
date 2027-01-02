// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line on a session that starts by itself with nothing to stop it, where it is created. It tells and asks nothing: the
// permissions are the user's choice, and they are those the session really gets, as in AskingModeNote.
import type { ReactElement } from 'react';
import { bypassNote, type StartAsked } from '../../../../shared/src/start-permissions';

interface BypassNoteProps extends StartAsked {
  /** It starts from a text that others can write, such as a pull request or what a command prints. */
  fromOthers?: boolean;
}

export function BypassNote({ fromOthers = false, ...start }: Readonly<BypassNoteProps>): ReactElement | null {
  const note = bypassNote(start, fromOthers);
  return note === null ? null : <div className="settings-notice bypass-mode">{note}</div>;
}
