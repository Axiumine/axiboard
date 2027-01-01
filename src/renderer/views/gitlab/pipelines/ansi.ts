// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job log as lines with their colours and sections. The parser is shared with the terminal (shared/src/log-ansi.ts).
export { applyCodes, parseLog, spansOf, xterm256 } from '../../../../../shared/src/log-ansi';
export type { LogLine, Span, Style } from '../../../../../shared/src/log-ansi';
