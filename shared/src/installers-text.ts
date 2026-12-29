// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The installers of the Commands palette, as the phone app and the terminal interface show them: the list and its
// search, how the last run of an entry went, and what is asked before anything runs.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

import type { DeviceInstaller, DeviceInstallerRun, DeviceInstallers, DeviceInstallerSettings } from './remote/dto-installers';

/** The CLIs that can follow an install. */
type InstallerCli = 'claude' | 'codex' | 'opencode';

/** What the last run of an entry is: a word beside its name, and a longer one with its end. */
interface InstallerRunWords {
  badge?: string;
  words: string;
}

/** A question to answer with yes before something runs or is lost. */
interface InstallerQuestion {
  title: string;
  text: string;
  yes: string;
  danger?: boolean;
}

const INSTALLER_CLIS: readonly InstallerCli[] = ['claude', 'codex', 'opencode'];
const CLI_NAMES: ReadonlyMap<string, string> = new Map([
  ['session', "The session's CLI"],
  ['claude', 'Claude Code'],
  ['codex', 'Codex'],
  ['opencode', 'OpenCode'],
]);
const RUN_WORDS: ReadonlyMap<string, InstallerRunWords> = new Map(
  Object.entries({
    waiting: { badge: 'Waiting', words: 'Waiting for another install to end.' },
    running: { badge: 'Installing…', words: 'Installing' },
    installed: { badge: 'Installed', words: 'Installed' },
    already: { badge: 'Installed', words: 'Already installed' },
    failed: { badge: 'Failed', words: 'Not installed' },
    cancelled: { words: 'Cancelled' },
    interrupted: { words: 'Interrupted: Axiboard was closed' },
  } satisfies Record<DeviceInstallerRun['status'], InstallerRunWords>),
);
const INSTALL_SCOPES: readonly { key: DeviceInstallerSettings['scope']; label: string }[] = [
  { key: 'recommended', label: 'As the project recommends' },
  { key: 'user', label: 'For me, in every project' },
  { key: 'project', label: 'Only in this project' },
];
/** The time limits offered for an install in the background, in minutes. */
const INSTALL_TIMEOUTS: readonly number[] = [5, 15, 30, 60];
const RESTORE_QUESTION: InstallerQuestion = { title: "Restore the app's installers?", text: 'What you changed in them is lost. Your own installers stay.', yes: 'Restore', danger: true };

/** A CLI's name; one that is not known is said as it came. */
const installerCliName = (id: string): string => CLI_NAMES.get(id) ?? id;

/** How a run is said; a status this app does not know is said as it came. */
const runWords = (status: string): InstallerRunWords => RUN_WORDS.get(status) ?? { words: status };

const categoriesOf = (installers: readonly DeviceInstaller[]): string[] => [...new Set(installers.map((entry) => entry.category))].sort((a, b) => a.localeCompare(b));

/** What a search reads of an entry. */
const installerText = ({ name, owner, category, description }: DeviceInstaller): string => `${name} ${owner} ${category} ${description}`;

/** The entries of a category ('' for all) that have every word of `query`, in their own order. */
function filterInstallers(installers: readonly DeviceInstaller[], query: string, category: string): DeviceInstaller[] {
  const words = query.trim().toLowerCase().split(/\s+/);
  return installers.filter((entry) => {
    if (category && entry.category !== category) return false;
    const text = installerText(entry).toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** What an empty list says: of a list with `total` entries. */
const noInstallers = (total: number): string => (total ? 'Nothing matches.' : 'No installers. Restore the defaults below.');

/** The CLI an install of this session goes by: Claude Code for a session that has none of the three. */
const sessionInstallCli = (cli: string): InstallerCli => INSTALLER_CLIS.find((known) => known === cli) ?? 'claude';

/** The CLI that runs an install in the background. */
function installEngine(settings: Pick<DeviceInstallerSettings, 'engine'>, cli: string): InstallerCli {
  return settings.engine === 'session' ? sessionInstallCli(cli) : settings.engine;
}

const isInstalling = (run: DeviceInstallerRun | undefined): boolean => run?.status === 'waiting' || run?.status === 'running';

const isInstalled = (run: DeviceInstallerRun | undefined): boolean => run?.status === 'installed' || run?.status === 'already';

/** When and where a run ended; nothing while it has not. */
function runEnd(run: DeviceInstallerRun): string {
  if (run.endedAt === null) return '';
  return ` · ${new Date(run.endedAt).toLocaleString()} · ${installerCliName(run.cli)} · ${run.folder}`;
}

/** How the last run of an entry went, with what it said. */
function runDetail(run: DeviceInstallerRun): string {
  const summary = run.summary ? `\n${run.summary}` : '';
  return `${runWords(run.status).words}${runEnd(run)}${summary}`;
}

function runHereQuestion(entry: DeviceInstaller, cli: string): InstallerQuestion {
  const name = installerCliName(sessionInstallCli(cli));
  return { title: `Run the install of ${entry.name}?`, text: `The install prompt is typed in this session and sent. ${name} follows the steps of ${entry.url}.`, yes: 'Run' };
}

function backgroundQuestion(entry: DeviceInstaller, { runs, settings }: Pick<DeviceInstallers, 'runs' | 'settings'>, cli: string): InstallerQuestion {
  const verb = isInstalled(runs[entry.id]) ? 'Update' : 'Install';
  const name = installerCliName(installEngine(settings, cli));
  return {
    title: `${verb} ${entry.name} in the background?`,
    text: `${name} follows the steps of ${entry.url} in this session's folder, on the computer, out of sight and with every permission given. It cannot ask you anything. It is stopped after ${settings.timeoutMin} minutes.`,
    yes: verb,
  };
}

function deleteQuestion(entry: DeviceInstaller): InstallerQuestion {
  const text = entry.origin === 'own' ? 'It cannot be brought back.' : 'Restore defaults brings it back.';
  return { title: `Delete ${entry.name} from the list?`, text, yes: 'Delete', danger: true };
}

/** What an export of the user's installers wrote. */
const exportedText = (count: number): string => `${count} exported.`;

/** "2 added, 1 already in the list." */
function importedText({ added, duplicates, invalid }: { added: number; duplicates: number; invalid: number }): string {
  const said = [`${added} added`, duplicates ? `${duplicates} already in the list` : '', invalid ? `${invalid} not valid` : ''].filter(Boolean).join(', ');
  return `${said}.`;
}

export { exportedText, importedText, installerText, INSTALLER_CLIS, INSTALL_SCOPES, INSTALL_TIMEOUTS, RESTORE_QUESTION, installerCliName, runWords, categoriesOf, filterInstallers, noInstallers, sessionInstallCli, installEngine, isInstalling, isInstalled, runDetail, runHereQuestion, backgroundQuestion, deleteQuestion };
export type { InstallerCli, InstallerQuestion, InstallerRunWords };
