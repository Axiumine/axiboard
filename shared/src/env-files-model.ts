// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// env-files-model.js — the preload file of a project and of its folders.
// Every project folder has a local.sh, made with the project; an attached
// folder can have one of its own, made from the Preload tab. Before a session or a
// terminal starts, its shell sources them (main.js open-terminal): in the
// project folder only the project's file, in an attached folder the project's
// and then that folder's, so a variable the folder sets wins.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
const ENV_FILE_NAME = 'local.sh';
const ENV_FILE_TEMPLATE = '#!/bin/bash\n\n\n';

/** How the files are loaded, in the words the Preload tab shows on both apps. */
const ENV_RULES: readonly string[] = [
  'A session or terminal started in the project folder, or in a folder inside it that is not attached, loads only the project\'s file.',
  'One started in an attached folder, or in a worktree of it, loads the project\'s file first and then the folder\'s, so the folder wins when both set the same variable.',
  'The session\'s shell (bash, zsh or sh) sources them after your own startup files, between set -a and set +a: plain VAR=value lines are exported too. Under zsh, bash-only syntax such as arrays or shopt does not work.',
  'A change applies to sessions started after you save it; running sessions keep the environment they started with.',
  'fish, nu, PowerShell, cmd and WSL terminals do not load them.',
];

/** What a session started in an entry's folder loads, for the line above the editor. */
function loadOrderText(kind: 'project' | 'folder' | 'worktree' | string): string {
  return kind === 'project'
    ? 'Sessions started here load only this file.'
    : `Sessions started here load the project's ${ENV_FILE_NAME} first, then this one.`;
}

export {
  ENV_FILE_NAME,
  ENV_FILE_TEMPLATE,
  ENV_RULES,
  loadOrderText,
};
