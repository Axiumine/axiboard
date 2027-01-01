// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the phone app's Settings has beside the settings themselves, and here has a view of its own area.
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import type { SettingRow } from './rows';

const link = (opens: string, title: string, help: string): SettingRow => ({ id: opens, tab: 'application', section: 'More', title, help, value: '', kind: 'open', opens });

export const linkRows = (): SettingRow[] => [
  link('installers.check', 'Installation', 'Whether what Axiboard works with on the computer is in order.'),
  link('database.upkeep', 'Database', "The room the computer's database takes, and a project's old data in it."),
  link('knowledge.program', 'Node Knowledge', 'The codebase-memory-mcp program and its settings.'),
  link('prompt-improver.settings', 'Prompt Improver', 'The button that rewrites the prompt you are writing.'),
  link('agents.settings', 'Agents & Squads', 'Which agents sessions can call, the squads, and the JSON files of both.'),
  link('shortcuts.settings', 'Shortcuts', 'The keys of every command, and the prefix key.'),
];

/** The desktop's "While you are away" of the CLIs tab. */
export const awayLinkRows = (): SettingRow[] => [
  { id: 'away.settings', tab: 'agents', section: AWAY_WORDS.away, title: 'Quota reserve and morning summary', help: `${AWAY_WORDS.byDay}, ${AWAY_WORDS.atNight.toLowerCase()}, the night’s hours and the time of the morning summary.`, value: '', kind: 'open', opens: 'away.settings' },
];
