// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import type { PromptImproverInfo } from '@axiboard/shared/remote/dto-review';
import { FIELDS, searchParts, searchSettings, searchStatus } from '@axiboard/shared/settings-model';
import type { KnowledgeBinary, KnowledgeConfig } from '../knowledge';
import { settingsEntries, type ComputerInfo, type SettingsSources } from '../search';
import { settingsTabs } from '../tabs';
import type { GlobalSettingsInfo } from '../types';

// knowledge.ts reads the computer through these, which this test does not.
jest.mock('@/projects/queries', () => ({ act: jest.fn() }));
jest.mock('@/remote/query', () => ({ queryClient: {} }));
jest.mock('@/store/connection', () => ({ useCapability: jest.fn(), useConnection: jest.fn() }));

const computer: ComputerInfo = {
  desktop: { addresses: ['192.0.2.10'], port: 8787, pairedAt: 0 },
  computers: ['Studio', 'Laptop'],
  routes: ['Local network'],
  hello: { appVersion: '1.21.0', deviceName: 'Demo phone' },
  offline: false,
  mobileVersion: '1.21.0',
  keepAlive: true,
  screenYes: false,
};

const global: GlobalSettingsInfo = {
  values: {
    appTheme: 'axiboard',
    disabledHarnesses: [],
    permissionMode: null,
    worktree: false,
    worktreeName: '',
    chrome: false,
    addDirs: '',
    codexSandbox: 'workspace-write',
    codexApproval: '',
    codexModel: '',
    preLaunchCmd: '',
    accentColor: '#8088ff',
    uiFont: 'default',
    codeFont: 'default',
    shellProfile: 'auto',
    visibleSessionCount: 5,
    sessionMaxAgeDays: 3,
    sidebarMessageCount: true,
    navBackDepth: 20,
    terminalEngine: 'hc',
    projectsRoot: '',
    mcpEmulation: false,
    agentSessions: true,
    agentSessionsMaxChildren: 6,
    agentSessionsMaxDepth: 2,
    agentSessionsMaxRunning: 10,
    agentSessionsQuotaPercent: 0,
    agentSessionsRead: 'squad',
    agentSessionsGuard: false,
    agentSessionsForbid: '',
    editorPrefs: { minimap: true, stickyScroll: true, whitespace: false, usageHints: true, vim: false },
    languageServers: true,
    desktopNotifications: true,
    notifyAttention: true,
    notifyFinished: true,
    notifyQuietMinutes: 30,
    notifyAgents: true,
    agentTextComputer: true,
    agentTextPhone: true,
    notificationsNumber: true,
    notificationsArchiveDays: 0,
    notificationsDeleteDays: 0,
    // Every switch of the Features tab, as the catalog has it.
    ...Object.fromEntries(FIELDS.filter((field) => field.tab === 'features').map((field) => [field.key, true])),
    ...Object.fromEntries(FIELDS.filter((field) => field.tab === 'voice').map((field) => [field.key, field.default])),
    // Who does the work, as it is before the user chooses.
    ...Object.fromEntries(FIELDS.filter((field) => field.section === 'Who does the work').map((field) => [field.key, field.default])),
    ...{ ideBasePort: 49746 },
  },
  options: {
    harnesses: [
      { id: 'claude', label: 'Claude Code', enabled: true },
      { id: 'codex', label: 'Codex', enabled: true },
    ],
    shellProfiles: [],
    terminalEngine: { engine: 'hc', version: '0.6.1', source: 'bundled', path: '/Users/demo/app/herdr-core', session: 'axiboard' },
    templatesDir: '/Users/demo/.axiboard/templates',
  },
};

const binary: KnowledgeBinary = {
  found: { version: '0.8.1', source: 'agents', path: '/Users/demo/.local/bin/codebase-memory-mcp', ok: true },
  minimum: '0.6.0',
  latest: null,
  updateAvailable: false,
  pinned: '0.8.1',
  installDir: '/Users/demo/.axiboard/bin',
  canDownload: true,
};
const config: KnowledgeConfig = { values: { auto_index: 'true' }, keys: { auto_index: 'bool', ui_enabled: 'bool' } };

const improver: PromptImproverInfo = {
  settings: { enabled: true, confirm: true, engine: 'session', context: 'recent', recentTurns: 4, models: { claude: '', codex: '', opencode: '' }, timeoutSec: 120, template: null },
  defaultTemplate: 'Improve it.',
  placeholders: [],
  clis: ['claude'],
};

const tabs = settingsTabs({ global: true, knowledge: true, improver: true }, global);
const all: SettingsSources = { computer, global, binary, config, improver };
const ids = (sources: SettingsSources, tab: string) =>
  settingsEntries(tabs, sources)
    .filter((e) => e.tab === tab)
    .map((e) => e.id);

describe('settingsEntries', () => {
  it('finds the switch of the apps outside Axiboard, with a computer that has it', () => {
    const found = (externalApps: boolean) => settingsEntries(tabs, { ...all, externalApps }).filter(({ id }) => id === 'external-apps');
    expect(found(true)).toEqual([expect.objectContaining({ tab: 'agents', title: 'Let other apps use Axiboard', where: 'CLIs › Apps outside Axiboard' })]);
    expect(found(false)).toEqual([]);
  });

  it('finds a command of the computer by its name, in its group', () => {
    const entries = settingsEntries(settingsTabs({ global: false, knowledge: false, improver: false, shortcuts: true }), {});
    expect(entries.find(({ title }) => title === 'Fork session')).toEqual({ tab: 'shortcuts', id: 'shortcut:fork', title: 'Fork session', description: '', where: 'Shortcuts › Session' });
  });

  it("lists the rows tab by tab, in the tabs' order", () => {
    const order = [...new Set(settingsEntries(tabs, all).map((e) => e.tab))];
    expect(order).toEqual(['computer', 'application', 'notifications', 'features', 'agents', 'voice', 'editor', 'knowledge', 'improver']);
  });

  it('has a row for every field of the shared catalog, with those only the computer may change', () => {
    const found = new Set(settingsEntries(tabs, all).map((e) => e.id));
    // The CLIs have a row each, the Editor's preferences one per preference.
    const shown = FIELDS.filter((f) => f.kind !== 'harnesses' && f.kind !== 'editorPrefs');
    expect(shown.filter((f) => !found.has(f.key)).map((f) => f.key)).toEqual([]);
    expect(found).toContain('agentsSeeScreen');
    expect(found).toContain('axiboardUsesScreen');
    expect(ids(all, 'voice').at(-1)).toBe('voice-try');
    expect(found).toContain('harness:claude');
    expect(found).toContain('editorPrefs.minimap');
  });

  it('leaves out what an older computer does not have', () => {
    const { notifyAgents, ...values } = global.values;
    expect(notifyAgents).toBe(true);
    const older = ids({ ...all, global: { ...global, values } }, 'notifications');
    expect(older).toContain('desktopNotifications');
    expect(older).not.toContain('notifyAgents');
  });

  it('never gives two rows of a tab the same id', () => {
    const keys = settingsEntries(tabs, all).map((e) => `${e.tab}:${e.id}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('puts Project Templates after Projects Folder, with the folder', () => {
    const rows = settingsEntries(tabs, all);
    const at = rows.findIndex((e) => e.id === 'projectsRoot');
    expect(rows[at + 1]).toMatchObject({ id: 'templates', title: 'Project Templates', where: 'Application' });
    expect(rows[at + 1].description).toContain('/Users/demo/.axiboard/templates');
  });

  it('says which engine runs the sessions beside Terminal Engine', () => {
    const row = settingsEntries(tabs, all).find((e) => e.id === 'terminalEngine');
    expect(row?.description).toContain('Now: herdr-core 0.6.1');
  });

  it("finds the settings of sessions started by sessions, last in CLIs, with the desktop's words", () => {
    const rows = settingsEntries(tabs, all);
    expect(
      rows
        .filter((e) => e.tab === 'agents')
        .slice(-8)
        .map((e) => [e.id, e.title, e.where]),
    ).toEqual([
      ['agentSessions', 'Let sessions start other sessions', 'CLIs › Sessions started by sessions'],
      ['agentSessionsMaxChildren', 'Most sessions one session can start', 'CLIs › Sessions started by sessions'],
      ['agentSessionsMaxDepth', 'Most levels of sessions started by sessions', 'CLIs › Sessions started by sessions'],
      ['agentSessionsMaxRunning', 'Most sessions started by sessions running at once', 'CLIs › Sessions started by sessions'],
      ['agentSessionsQuotaPercent', 'Usage at which sessions start no more sessions (%)', 'CLIs › Sessions started by sessions'],
      ['agentSessionsRead', 'What sessions can read of other sessions', 'CLIs › Sessions started by sessions'],
      ['agentSessionsGuard', 'Hold dangerous commands in Claude sessions started by sessions', 'CLIs › Sessions started by sessions'],
      ['agentSessionsForbid', 'Commands to hold (one regular expression per line; empty for the built-in list)', 'CLIs › Sessions started by sessions'],
    ]);
    expect(rows.find((e) => e.id === 'agentSessionsGuard')?.description).toBe('Checks the shell commands (Bash and PowerShell) of Claude sessions only. Codex and OpenCode sessions started by sessions are not checked.');
    expect(rows.find((e) => e.id === 'agentSessions')?.description).toBe("Sessions get Axiboard's tools to start sessions in your projects, read them and message them.");
    expect(rows.find((e) => e.id === 'agentSessionsMaxChildren')?.description).toBe('Counts every session it has started, including those that have ended.');
    expect(rows.find((e) => e.id === 'agentSessionsMaxDepth')?.description).toBe('With 1, a session started by another session cannot start more.');
    expect(rows.find((e) => e.id === 'agentSessionsMaxRunning')?.description).toBe('Across all projects. Sessions you start yourself do not count.');
  });

  it('says the tab and the section, once when they are named the same', () => {
    const rows = settingsEntries(tabs, all);
    expect(rows.find((e) => e.id === 'worktree')?.where).toBe('CLIs › Claude CLI Options');
    expect(rows.find((e) => e.id === 'editorPrefs.vim')?.where).toBe('Editor');
    expect(rows.find((e) => e.id === 'addresses')?.where).toBe('Computer');
  });

  it('lists the Computer rows the tab shows in its state', () => {
    expect(ids(all, 'computer')).toEqual(['computers', 'desktop-version', 'mobile-version', 'source', 'licenses', 'device', 'addresses', 'paired', 'notifications', 'keep-connected', 'add-computer', 'forget']);
    const away = { computer: { ...computer, routes: ['Local network', 'ngrok'], hello: null, offline: true, keepAlive: false } };
    expect(ids({ computer: { ...computer, screenYes: true } }, 'computer')).toEqual(expect.arrayContaining(['paired', 'screen-yes', 'notifications']));
    expect(ids(away, 'computer')).toEqual(['computers', 'route', 'desktop-version', 'mobile-version', 'source', 'licenses', 'addresses', 'paired', 'notifications', 'reconnect', 'add-computer', 'forget']);
  });

  it("has CBM's settings only while the program can be used, and never the Lens", () => {
    expect(ids(all, 'knowledge')).toEqual(['program', 'auto_index']);
    expect(ids({ binary: { ...binary, found: null }, config }, 'knowledge')).toEqual(['program']);
    expect(ids({ binary }, 'knowledge')).toEqual(['program']);
  });

  it('has the reset of the improver prompt only when it is yours', () => {
    expect(ids(all, 'improver')).not.toContain('reset');
    const yours = { improver: { ...improver, settings: { ...improver.settings, template: 'Mine' } } };
    expect(ids(yours, 'improver')).toContain('reset');
  });

  it('leaves out the tabs not shown and the ones not read yet', () => {
    const older = settingsTabs({ global: false, knowledge: false, improver: true });
    expect([...new Set(settingsEntries(older, all).map((e) => e.tab))]).toEqual(['computer', 'improver']);
    expect([...new Set(settingsEntries(tabs, { computer }).map((e) => e.tab))]).toEqual(['computer']);
  });
});

describe("searching the phone's settings", () => {
  const rows = settingsEntries(tabs, all);

  it('gives the title matches first, then the description matches, each once', () => {
    const found = searchSettings(rows, 'terminal');
    expect(found.titles.map((e) => e.id)).toEqual(['terminalEngine']);
    expect(found.descriptions.map((e) => e.id)).toEqual(['appTheme', 'uiFont', 'codeFont', 'shellProfile', 'axiboardUsesScreen', 'voiceDictationButton']);
  });

  it('leaves out the accent color under a theme that has its own', () => {
    expect(searchSettings(rows, 'accent').titles.map((e) => e.id)).toEqual(['accentColor']);
    const themed = { ...all, global: { ...all.global!, values: { ...all.global!.values, appTheme: 'dracula' } } };
    expect(searchSettings(settingsEntries(tabs, themed), 'accent').titles).toEqual([]);
  });

  it("finds the phone's own rows too", () => {
    expect(searchSettings(rows, 'forget').titles.map((e) => e.id)).toEqual(['forget']);
    expect(searchSettings(rows, 'time limit').titles.map((e) => e.id)).toEqual(['timeout']);
  });

  it('cuts a text at the words searched for', () => {
    expect(searchParts('Terminal Theme', 'theme')).toEqual([
      { text: 'Terminal ', match: false },
      { text: 'Theme', match: true },
    ]);
    expect(searchStatus('zzz', searchSettings(rows, 'zzz').titles.length)).toBe('No setting matches “zzz”.');
  });
});
