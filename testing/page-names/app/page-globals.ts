// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The globals the pages' classic helper scripts defined (utils.js, icons.js, tool-window.js, the window's copies of
// the modules of shared and src/common), for the tests that drive a page by those names (R23g;
// testing/page-names/README.md). Until R23g each page's islands bundle published them; no production module does any
// more: the pages' code imports what it uses. The same names with the same values, on `target` (window; a test's own
// context), from the TypeScript modules, never from a copy.
//
// Each publish* stands for one script. testing/islands-build.js calls installPageGlobals first, with the scripts the
// page loaded (testing/classic/pages.js, removedTags), in their tag order; testing/golden/load-legacy.js publishes one
// script where its tag was when no islands bundle runs.
import * as ActionIconsModule from '../../../shared/src/action-icons';
import * as ActionsModelModule from '../../../shared/src/actions-model';
import * as CommandCatalogModelModule from '../../../shared/src/command-catalog-model';
import * as DonateModule from '../../../shared/src/donate';
import * as EarlierMessagesModule from '../../../shared/src/earlier-messages';
import * as EnvFilesModelModule from '../../../shared/src/env-files-model';
import * as FileIconsModule from '../../../shared/src/file-icons';
import * as FileSelectionModule from '../../../shared/src/file-selection';
import * as GitChangeActionsModule from '../../../shared/src/git-change-actions';
import * as GitDiffModelModule from '../../../shared/src/git-diff-model';
import * as KnowledgeModelModule from '../../../shared/src/knowledge-model';
import * as MarkdownLinksModule from '../../../shared/src/markdown-links';
import * as PinnedOrderModule from '../../../shared/src/pinned-order';
import * as PlanParserModule from '../../../shared/src/plan-parser';
import * as PromptImproverModelModule from '../../../shared/src/prompt-improver-model';
import * as RepoColorsModule from '../../../shared/src/repo-colors';
import * as RepoSelectionModule from '../../../shared/src/repo-selection';
import * as SessionConfigModule from '../../../shared/src/session-config';
import * as SessionViewModelModule from '../../../shared/src/session-view-model';
import * as SettingsChoicesModule from '../../../shared/src/settings-choices';
import * as SettingsModelModule from '../../../shared/src/settings-model';
import * as SettingsVoiceModule from '../../../shared/src/settings-voice';
import * as SettingsWorkModule from '../../../shared/src/settings-work';
import * as SnoozeModule from '../../../shared/src/snooze';
import * as StarTintsModule from '../../../shared/src/star-tints';
import * as TextSearchModule from '../../../shared/src/text-search';
import * as UsageChartModule from '../../../shared/src/usage-chart';
import * as NewProjectModelModule from '../../../src/common/new-project-model';
import * as ProjectIconModule from '../../../src/common/project-icon';
import * as ScheduleTimeModule from '../../../src/common/schedule-time';
import * as SquadPresetsModule from '../../../src/common/squad-presets';
import { FILE_ICON_THEME } from '../../../src/renderer/ui/file-icon-theme.generated';
import { ICONS } from '../../../src/renderer/ui/icons';
import { setupWindowPin } from '../../../src/renderer/ui/tool-window';
import { CLIS, LAUNCH_CLIS, cleanDisplayName, cliCanFork, cliIconClass, encodeProjectPath, escapeAttr, escapeHtml, formatDate, harnessIcon, harnessLabel, shellEscape, shortProjectPath } from '../../../src/renderer/ui/utils';
import { byName } from '../../must';
import { unchecked } from '../../stand-in';

type Globals = Record<string, unknown>;
const pageGlobals = (): Globals => byName(window);

/** A module's exports as the API object its classic copy put on the page (a plain object, export order). */
const api = <T extends object>(module: T): T => ({ ...module });

/** action-icons.js (shared): window.ActionIcons. */
export function publishActionIcons(target: Globals = pageGlobals()): void {
  target.ActionIcons = api(ActionIconsModule);
}

/** icons.js: window.ICONS (ui/icons.ts, the same markup). */
export function publishIcons(target: Globals = pageGlobals()): void {
  target.ICONS = ICONS;
}

/** tool-window.js: setupWindowPin (what the script then ran at load is windowPinAtLoad, ui/tool-window.ts, which the page's island calls). */
export function publishToolWindow(target: Globals = pageGlobals()): void {
  target.setupWindowPin = setupWindowPin;
}

/** session-config.js (shared): window.SessionConfig. */
export function publishSessionConfig(target: Globals = pageGlobals()): void {
  target.SessionConfig = api(SessionConfigModule);
}

/**
 * utils.js: its functions (ui/utils.ts, the same results), CLIS and LAUNCH_CLIS,
 * and the session dialogs' choices it took from SessionConfig when it loaded
 * (a page without SessionConfig got a ReferenceError, as here).
 */
export function publishUtils(target: Globals = pageGlobals()): void {
  const config = unchecked<Pick<typeof SessionConfigModule, 'PERMISSION_MODES' | 'CODEX_SANDBOX_MODES' | 'CODEX_APPROVAL_POLICIES'> | undefined>(target.SessionConfig);
  if (!config) throw new ReferenceError('SessionConfig is not defined');
  const functions = {
    shortProjectPath,
    harnessLabel,
    harnessIcon,
    cliIconClass,
    cliCanFork,
    encodeProjectPath,
    cleanDisplayName,
    formatDate,
    escapeHtml,
    escapeAttr,
    shellEscape,
  };
  for (const [name, fn] of Object.entries(functions)) {
    target[name] = fn;
  }
  Object.assign(target, {
    CLIS,
    LAUNCH_CLIS,
    PERMISSION_MODES: config.PERMISSION_MODES,
    CODEX_SANDBOX_MODES: config.CODEX_SANDBOX_MODES,
    CODEX_APPROVAL_POLICIES: config.CODEX_APPROVAL_POLICIES,
  });
}

/**
 * A src/common module (a classic script for the pages, a CommonJS module for
 * main): bundled, its API is its module.exports, the namespace's default.
 */
const commonApi = (module: unknown): Globals => {
  const value = unchecked<{ default?: unknown }>(module).default ?? module;
  return { ...unchecked<Globals>(value) };
};

/**
 * The scripts that set one global, a module's API object (or, `null`, its
 * exports straight onto window), as testing/build-classic.mjs and src/common's
 * classic copies did.
 */
const MODULES = {
  'text-search': ['TextSearch', () => api(TextSearchModule)],
  'file-icons': [null, () => api(FileIconsModule)],
  'git-diff-model': ['GitDiffModel', () => api(GitDiffModelModule)],
  'git-change-actions': ['GitChangeActions', () => api(GitChangeActionsModule)],
  'markdown-links': ['MarkdownLinks', () => api(MarkdownLinksModule)],
  'file-selection': ['FileSelection', () => api(FileSelectionModule)],
  'settings-choices': ['SettingsChoices', () => api(SettingsChoicesModule)],
  'settings-work': ['SettingsWork', () => api(SettingsWorkModule)],
  'settings-voice': ['SettingsVoice', () => api(SettingsVoiceModule)],
  'settings-model': ['SettingsModel', () => api(SettingsModelModule)],
  'squad-presets': [null, () => commonApi(SquadPresetsModule)],
  'command-catalog-model': ['CommandCatalogModel', () => api(CommandCatalogModelModule)],
  'prompt-improver-model': ['PromptImproverModel', () => api(PromptImproverModelModule)],
  'earlier-messages': [null, () => api(EarlierMessagesModule)],
  'session-view-model': ['SessionViewModel', () => api(SessionViewModelModule)],
  'star-tints': ['StarTints', () => api(StarTintsModule)],
  'pinned-order': ['PinnedOrder', () => api(PinnedOrderModule)],
  'repo-colors': ['RepoColors', () => api(RepoColorsModule)],
  'repo-selection': ['RepoSelection', () => api(RepoSelectionModule)],
  'plan-parser': [null, () => api(PlanParserModule)],
  snooze: [null, () => api(SnoozeModule)],
  'schedule-time': [null, () => commonApi(ScheduleTimeModule)],
  'project-icon': [null, () => commonApi(ProjectIconModule)],
  'new-project-model': ['NewProjectModel', () => commonApi(NewProjectModelModule)],
  'env-files-model': ['EnvFilesModel', () => api(EnvFilesModelModule)],
  'knowledge-model': ['KnowledgeModel', () => api(KnowledgeModelModule)],
  'actions-model': ['ActionsModel', () => api(ActionsModelModule)],
  'usage-chart': ['UsageChart', () => api(UsageChartModule)],
  donate: ['Donate', () => api(DonateModule)],
} as const satisfies Record<string, readonly [string | null, () => object]>;

/** One of MODULES: its API object as its global, or its exports onto the page. */
function publishModule(name: keyof typeof MODULES, target: Globals): void {
  const [global, make] = MODULES[name];
  if (global) target[global] = make();
  else Object.assign(target, make());
}

/** file-icon-theme.js (scripts/build-file-icons.mjs): window.FILE_ICON_THEME, the file icons' theme. */
export function publishFileIconTheme(target: Globals = pageGlobals()): void {
  target.FILE_ICON_THEME = FILE_ICON_THEME;
}

/** The helper scripts a page loaded, by name: what its islands bundle publishes, in this order. */
export type PageHelper = 'action-icons' | 'icons' | 'tool-window' | 'session-config' | 'utils' | 'file-icon-theme' | keyof typeof MODULES;

const PUBLISH: Record<'action-icons' | 'icons' | 'tool-window' | 'session-config' | 'utils' | 'file-icon-theme', (target?: Globals) => void> = {
  'action-icons': publishActionIcons,
  icons: publishIcons,
  'tool-window': publishToolWindow,
  'session-config': publishSessionConfig,
  utils: publishUtils,
  'file-icon-theme': publishFileIconTheme,
};

const publishesItself = (helper: PageHelper): helper is keyof typeof PUBLISH => Object.hasOwn(PUBLISH, helper);

/** Publish the globals of `helpers`, in the order given (the order of the page's old tags). */
export function installPageGlobals(helpers: readonly PageHelper[], target: Globals = pageGlobals()): void {
  for (const helper of helpers) {
    if (publishesItself(helper)) PUBLISH[helper](target);
    else publishModule(helper, target);
  }
}
