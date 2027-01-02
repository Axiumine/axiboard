// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app asks of the CLIs: the command catalog (command-catalog.ts, ipc/commands.ts), what a
// CLI run out of sight needs of a session (app/cli-run-context.ts), the prompt improver
// (prompt-improver.ts, ipc/prompt-improver.ts) and the installers of the Commands palette
// (installers/). Moved from main.ts unchanged; main.ts's state is read when they are asked.

import { app, BrowserWindow, net } from 'electron';
import type { BrowserWindow as BrowserWindowType } from 'electron';
import path from 'path';
import type { OtherCli } from '../../../shared/src/other-cli';
import * as PromptImproverModel from '../../../shared/src/prompt-improver-model';
import type { ClaudeAccounts } from '../claude-accounts';
import { createCommandCatalog } from '../command-catalog';
import { createDocsRefresher } from '../command-docs-refresh';
import { register as registerCommands } from '../ipc/commands';
import { register as registerPromptImprover } from '../ipc/prompt-improver';
import { createPromptImprover } from '../prompt-improver';
import * as sessionVersion from '../session-version';
import { runThroughShell } from '../shell-run';
import type { CatalogScanner, DbModule, ElectronMain, HarnessesModule, VersionsFor } from '../main-types';
import type { InstallerRunnerModule, InstallersDeps, InstallersIpcModule, InstallerStoreModule } from '../installers/types';
import type { CliRunContextModule, CliRunDeps } from './cli-run-context-types';

type ClaudeScanner = CatalogScanner<typeof import('../claude-local-commands').scanClaudeLocal>;

/** What the catalog reads of a session, running or not, and of its row. */
interface CatalogSession {
  realSessionId?: string | null;
  isPlainTerminal?: boolean;
  otherCli?: OtherCli;
  claudeAccount?: string | null;
  runtime?: string | null;
  projectPath?: string | null;
  launchAddDirs?: string[];
}

export interface CliToolsDeps {
  ipcMain: ElectronMain['ipcMain'];
  dialog: ElectronMain['dialog'];
  getSetting: DbModule['getSetting'];
  setSetting: DbModule['setSetting'];
  emit: (channel: string, ...args: unknown[]) => void;
  log: CliRunDeps['log'] & NonNullable<Parameters<typeof createPromptImprover>[0]['log']>;
  harnessEnabled: (id: string) => boolean;
  DEFAULT_HARNESS: string;
  versionsFor: VersionsFor;
  scanClaudeLocal: ClaudeScanner;
  scanCodexLocal: CatalogScanner<typeof import('../codex-local-commands').scanCodexLocal>;
  scanOpencodeLocal: CatalogScanner<typeof import('../opencode-local-commands').scanOpencodeLocal>;
  transcriptPath: HarnessesModule['transcriptPath'];
  claudeAccounts: ClaudeAccounts;
  /** The rest of what cli-run-context.ts reads, under its names there. */
  run: Omit<CliRunDeps, 'claudeAccounts' | 'commandCatalog' | 'commandCatalogContext' | 'log' | 'getCachedSession' | 'activeSessions'>;
  activeSessions: { get: (id: string) => CatalogSession | undefined };
  getCachedSession: (id: string) => { folder: string; runtime: string; projectPath: string | null } | null | undefined;
  createCliRunContext: CliRunContextModule['createCliRunContext'];
  newOpencodeId: () => string;
  /** A question that the app itself asks a CLI is not listed. */
  hideSession: (id: string) => void;
  database: ConstructorParameters<InstallerStoreModule['InstallerStore']>[0];
  InstallerStore: InstallerStoreModule['InstallerStore'];
  InstallerRunner: InstallerRunnerModule['InstallerRunner'];
  installers: InstallersIpcModule;
  notify: (sessionId: string, sent: ReturnType<InstallersIpcModule['installNotice']>) => unknown;
  mainWindow: () => BrowserWindowType | null;
}

type CachedRow = NonNullable<ReturnType<CliToolsDeps['getCachedSession']>>;

const isPlain = (session: CatalogSession | null, hint: string | null): boolean => !!(session && session.isPlainTerminal) || (!session && hint === 'terminal');

const accountOf = (session: CatalogSession | null, row: CachedRow | null, accounts: ClaudeAccounts) => session?.claudeAccount || (row ? accounts.idOfFolder(row.folder) : null);

const runtimeOf = (session: CatalogSession | null, row: CachedRow | null, hint: string | null, clis: () => string[]) => (session && session.runtime) || (row && row.runtime) || (hint && clis().includes(hint) ? hint : null);

/** Where it runs; and the CLI the user added that it runs, which has no catalog. */
const placeOf = (session: CatalogSession | null, row: CachedRow | null) => ({
  projectPath: (session && session.projectPath) || (row && row.projectPath) || null,
  addDirs: (session && session.launchAddDirs) || [],
  ...(session?.otherCli && { otherCli: session.otherCli }),
});

function transcriptOf(transcriptPath: CliToolsDeps['transcriptPath'], row: CachedRow | null): string | null {
  if (!row) return null;
  try {
    return transcriptPath(row);
  } catch {
    return null;
  }
}

/**
 * What the catalog needs to know of a session, running or not. `hint` is the
 * caller's own idea of the session's CLI, for one main does not know yet (a
 * session that has no transcript row so far).
 */
function createCatalogContext({ activeSessions, getCachedSession, transcriptPath, DEFAULT_HARNESS, claudeAccounts }: CliToolsDeps, clis: () => string[]) {
  return function commandCatalogContext(sessionId: string, hint: string | null = null) {
    const session = activeSessions.get(sessionId) || null;
    const row = getCachedSession((session && session.realSessionId) || sessionId) || null;
    const isPlainTerminal = isPlain(session, hint);
    const account = accountOf(session, row, claudeAccounts);
    return {
      runtime: runtimeOf(session, row, hint, clis) || DEFAULT_HARNESS,
      isPlainTerminal,
      transcript: isPlainTerminal ? null : transcriptOf(transcriptPath, row),
      ...placeOf(session, row),
      ...(account && account !== claudeAccounts.fallback() ? { configDir: claudeAccounts.configDir(account) } : {}),
    };
  };
}

// What the CLI of a session understands, for the terminal's Commands palette and the phone's sheet. The docs
// packed with the app, refreshed at most once a day when a catalog is opened (command-docs-refresh.ts);
// Electron's fetch follows the system proxy.
function createCatalog(deps: CliToolsDeps) {
  const { ipcMain, emit, harnessEnabled, versionsFor, scanClaudeLocal, scanCodexLocal, scanOpencodeLocal, getSetting } = deps;
  let commandDocs: ReturnType<typeof createDocsRefresher> | null = null;
  /** The user's own commands for a Claude session, from its account's folder. */
  function scanClaudeOf({ configDir, ...options }: { cwd?: string; addDirs?: string[]; configDir?: string | null }) {
    return scanClaudeLocal({ ...options, ...(configDir === undefined ? {} : { env: { ...process.env, CLAUDE_CONFIG_DIR: configDir ?? undefined } }) });
  }
  const commandCatalog = createCommandCatalog({
    versionsFor,
    localScanners: { claude: scanClaudeOf, codex: scanCodexLocal, opencode: scanOpencodeLocal },
    refreshed: (cli) => commandDocs?.current(cli) ?? null,
  });
  commandDocs = createDocsRefresher({
    cacheDir: path.join(app.getPath('userData'), 'command-catalog'),
    fetchImpl: (url, init) => net.fetch(url, init),
    packed: (cli) => commandCatalog.packed(cli),
    // The tag a CLI's own source is read at: the version installed now.
    versionOf: (cli) => sessionVersion.versionsFor({ cli }).installed || null,
    emit,
  });
  const commandCatalogContext = createCatalogContext(deps, () => commandCatalog.clis());
  registerCommands(ipcMain, () => ({ commandCatalog, harnessEnabled, commandCatalogContext, commandDocs, getSetting }));
  return { commandCatalog, commandCatalogContext };
}

// The prompt improver rewrites the prompt being written to a session's CLI with that CLI, or the one chosen in
// Settings, run once out of sight under the user's own sign-in. Its settings are `promptImprover` in the global
// settings (shared's prompt-improver-model).
function createImprover(deps: CliToolsDeps, { commandCatalog, commandCatalogContext }: ReturnType<typeof createCatalog>) {
  const { ipcMain, getSetting, setSetting, harnessEnabled, emit, log, activeSessions, getCachedSession, newOpencodeId, hideSession } = deps;
  const cliRunContext = deps.createCliRunContext(() => ({ ...deps.run, activeSessions, claudeAccounts: deps.claudeAccounts, commandCatalog, commandCatalogContext, getCachedSession, log }));
  const promptImprover = createPromptImprover({
    getSettings: () => (getSetting('global') || {}).promptImprover,
    getContext: cliRunContext,
    newOpencodeId,
    hideSession,
    tmpDir: app.getPath('temp'),
    log,
  });
  registerPromptImprover(ipcMain, () => ({
    promptImprover,
    PromptImproverModel,
    getSetting,
    setSetting,
    commandCatalog,
    harnessEnabled,
    emit,
  }));
  return cliRunContext;
}

// The installers of the Commands palette: the list, and the runs in the background, which start as the
// improver's do. How one ended goes to the notification center, for the session it was asked from.
function createInstallers(deps: CliToolsDeps, commandCatalog: { clis: () => string[] }, cliRunContext: ReturnType<typeof createImprover>) {
  const { ipcMain, dialog, getSetting, setSetting, emit, log, harnessEnabled, newOpencodeId, hideSession, InstallerStore, InstallerRunner } = deps;
  const { registerInstallers, tellInstallers, installerSettings, installNotice, isInstallerCli } = deps.installers;
  const installerStore = new InstallerStore(deps.database);
  const installerRunner = new InstallerRunner({
    store: installerStore,
    settings: () => installerSettings(getSetting),
    contextOf: cliRunContext,
    isCliEnabled: harnessEnabled,
    run: runThroughShell,
    changed: () => tellInstallers(installersDeps()),
    ended: (sessionId, installer, run) => deps.notify(sessionId, installNotice(installer, run)),
    newOpencodeId,
    hideSession,
    tmpDir: app.getPath('temp'),
    log,
  });
  const installersDeps = (): InstallersDeps => ({
    store: installerStore,
    runner: installerRunner,
    getSetting,
    setSetting,
    emit,
    dialog,
    BrowserWindow,
    mainWindow: deps.mainWindow(),
    clis: () => commandCatalog.clis().filter(harnessEnabled).filter(isInstallerCli),
  });
  registerInstallers(ipcMain, installersDeps);
  return { installerStore, installerRunner };
}

export function createCliTools(deps: CliToolsDeps) {
  const catalog = createCatalog(deps);
  const cliRunContext = createImprover(deps, catalog);
  return { cliRunContext, ...createInstallers(deps, catalog.commandCatalog, cliRunContext) };
}
