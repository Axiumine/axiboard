// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reader of the prompt being typed in a CLI's own input box, with the rows
// of an xterm terminal it reads, both of which the terminal version shares
// (shared/src/tui-prompt-reader.ts, xterm-rows.ts).
export { rowsFromXterm } from '../../../../shared/src/xterm-rows';
export type { Xterm } from '../../../../shared/src/xterm-rows';
export { readTuiPrompt, rowFromText, rowText, joinLines, clearKeys, typeKeys } from '../../../../shared/src/tui-prompt-reader';
