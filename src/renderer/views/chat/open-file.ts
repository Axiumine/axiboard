// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opens a file the conversation names the way the terminal does: the main
// process finds it (a name, the end of a path, `file.ts:12`) from the
// session's folder and project, and the file panel shows it in the editor.
import { stripLocation } from '../../../../shared/src/chat/file-refs';
import type { FileTarget } from '../../../../shared/src/terminal-links';
import { showContextMenu, placeMenu } from '../../ui/context-menu';
import { alertOnTarget } from '../../ui/overlay-target';
import { openFileInPanel } from '../files/file-panel';
import { fileContextOf } from './session-source';

type Position = { x: number; y: number };

/** ":line:column" after a path, as far as the target has them. */
function locationOf({ line, column }: FileTarget): string {
  if (!line) return '';
  const at = column ? `:${column}` : '';
  return `:${line}${at}`;
}

function formatTarget(target: FileTarget): string {
  return (target.filePath ?? '') + locationOf(target);
}

function open(sessionId: string, target: FileTarget): void {
  if (!target.filePath) return;
  void openFileInPanel(sessionId, target.filePath, { line: target.line, column: target.column });
}

/** Find `ref` for the session and open it; with several candidates, ask which one at `at`. */
export async function openFileRef(sessionId: string, ref: string, at: Position = { x: 20, y: 20 }): Promise<void> {
  let target: FileTarget | null | undefined;
  try {
    const targets = await window.api.resolveTerminalFiles([ref], fileContextOf(sessionId));
    target = targets?.[0];
  } catch {
    target = null;
  }
  if (!target) {
    alertOnTarget(`Could not open ${stripLocation(ref.trim()).split('/').pop() || ref}`);
    return;
  }
  if (target.choices?.length) {
    const menu = showContextMenu([{ head: 'Open which file?' }, ...target.choices.map((choice) => ({ label: choice.label ?? formatTarget(choice), hint: formatTarget(choice), onClick: () => open(sessionId, choice) }))], at);
    placeMenu(menu, at);
    return;
  }
  open(sessionId, target);
}
