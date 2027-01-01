// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pages of the desktop's Settings, and the parts of its pages, that are views of their own here: each is a row that
// opens the view. And the shortcuts, which are asked for in a dialog.
import { SQUADS_WORDS } from '@axiboard/shared/agents-squads-text';
import { INSTALLATION_HELP } from '@axiboard/shared/installation';
import { COMPACT_HELP } from '@axiboard/shared/maintenance-text';
import { showShortcuts } from '../../ui/shortcuts-dialog';
import type { SettingRow } from './rows';
import type { SettingsTabKey } from './sections';

interface Place {
  readonly tab: SettingsTabKey;
  readonly section: string;
}

interface Target {
  readonly opens: string;
  readonly focus?: Readonly<Record<string, string>>;
}

function link({ tab, section }: Place, title: string, help: string, to: Target): SettingRow {
  const focus: Readonly<Record<string, string>> = to.focus ?? {};
  const id = [to.opens, ...Object.values(focus)].join(':');
  return { id, tab, section, title, help, value: '', kind: 'open', ...to };
}

const application = (section: string): Place => ({ tab: 'application', section });

export const phoneRows = (): SettingRow[] => [link(application('Phone access'), 'Phone access', 'While it is on, a paired phone or tablet can see and drive Axiboard. Everything it sends is encrypted end to end.', { opens: 'access.phone' })];

export const installationRows = (): SettingRow[] => [link(application('Installation'), 'Check of the installation', INSTALLATION_HELP, { opens: 'installers.check' })];

export const databaseRows = (): SettingRow[] => [link(application('Database'), 'Space on disk', COMPACT_HELP, { opens: 'database.upkeep' })];

const OUTSIDE = 'An app such as Claude, on the web or on your phone, can read your projects and plans here, and more if you allow it. It comes from the Internet, through the tunnel of Mobile access, with a token you give it. Cloudflare or ngrok, which carry it, can see what passes.';

export const outsideRows = (): SettingRow[] => [link({ tab: 'agents', section: 'Apps outside Axiboard' }, 'Apps outside Axiboard', OUTSIDE, { opens: 'access.apps' })];

const squadsPage = (tab: 'squads' | 'agents' | 'files', help: string): SettingRow => link({ tab: 'squads', section: SQUADS_WORDS[tab] }, SQUADS_WORDS[tab], help, { opens: 'agents.settings', focus: { tab } });

export const squadRows = (): SettingRow[] => [
  squadsPage('squads', SQUADS_WORDS.about),
  squadsPage('agents', 'Every agent, with whether sessions can call it: its name, what it is for and its instructions.'),
  squadsPage('files', 'Import and export the JSON files of the squads and of the agents, and restore the defaults.'),
];

export const improverRows = (): SettingRow[] => [link({ tab: 'improver', section: 'Prompt Improver' }, 'Prompt Improver', 'The button that rewrites the prompt you are writing.', { opens: 'prompt-improver.settings' })];

export const knowledgeRows = (): SettingRow[] => [link({ tab: 'knowledge', section: 'Node Knowledge' }, 'codebase-memory-mcp', 'The program Node Knowledge runs, and its settings.', { opens: 'knowledge.program' })];

export const installerRows = (): SettingRow[] => [link({ tab: 'installers', section: 'Installers' }, 'Installers', 'The installers of the programs, how they are installed and the install prompt.', { opens: 'installers.list' })];

export const shortcutRows = (): SettingRow[] => [
  {
    id: 'shortcuts',
    tab: 'shortcuts',
    section: 'Shortcuts',
    title: 'Keys and shortcuts…',
    help: 'Every command with its key after the prefix: give it another, or none. The keys are kept on this terminal.',
    value: '',
    kind: 'action',
    press: async ({ dialogs, preferences, prefixKey }) => {
      await showShortcuts(dialogs, preferences, prefixKey);
      return null;
    },
  },
];
