// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// language-servers-model.ts — the Language servers section of a project's settings, on the phone and in the terminal.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { LanguageServerDto } from './remote/dto-lsp';

const APP_OFF = 'Language servers are switched off for the whole app: none starts in any project.';
const NONE_FOUND = "No language found in the project's folders yet.";
const LOOKING = "Looking at the project's folders…";

/** A server's line: what was found of its language, and the desktop's notes. */
function serverHelp(row: LanguageServerDto): string {
  const extensions: Record<string, number> = row.found?.extensions ?? {};
  const found = Object.entries(extensions)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([ext, n]) => `${ext} ${n}`)
    .join(', ');
  return [row.found ? `Found here: ${found}` : row.languages.join(', '), row.runsProjectCode ? 'runs project code' : '', row.weight === 'heavy' ? 'heavy' : '', row.installed ? row.command : 'not installed on the computer'].filter(Boolean).join(' · ');
}

/** The servers whose language is in the project (or that are on), and the rest, shown on demand. */
function splitServers(rows: readonly LanguageServerDto[]): { found: LanguageServerDto[]; rest: LanguageServerDto[] } {
  return { found: rows.filter((r) => r.found || r.enabled), rest: rows.filter((r) => !(r.found || r.enabled)) };
}

export { APP_OFF, NONE_FOUND, LOOKING, serverHelp, splitServers };
