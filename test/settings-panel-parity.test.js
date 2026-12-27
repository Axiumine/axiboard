// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// settings-panel.js and the shared catalog of the settings (settings-model.js):
// every setting of the catalog has its control in the panel, with the same
// label, the panel has a pane for each tab, and it saves each setting as it
// changes (no Save or Cancel). The help texts are the panel's own HTML and
// are not compared here.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { DESKTOP_TABS, FIELDS } = require(srcPaths.file('public/settings-model'));
const { WORK_FIELDS } = require(srcPaths.file('shared/src/settings-work'));
const { VOICE_FIELDS } = require(srcPaths.file('shared/src/settings-voice'));

// The Settings page is React now: its markup (SettingsForm.tsx, AgentsSections.tsx) and what it does once drawn (behaviour.ts).
const panel = ['SettingsForm.tsx', 'AgentsSections.tsx', 'behaviour.ts'].map((f) => fs.readFileSync(path.join(__dirname, '../src/renderer/views/settings', f), 'utf8')).join('\n');

// The control of each setting in the panel.
const PANEL_IDS = {
  permissionMode: 'sv-perm-mode',
  worktree: 'sv-worktree',
  worktreeName: 'sv-worktree-name',
  chrome: 'sv-chrome',
  addDirs: 'sv-add-dirs',
  codexSandbox: 'sv-codex-sandbox',
  codexApproval: 'sv-codex-approval',
  codexModel: 'sv-codex-model',
  preLaunchCmd: 'sv-pre-launch',
  appTheme: 'sv-app-theme',
  accentColor: 'sv-accent-color',
  uiFont: 'sv-ui-font',
  codeFont: 'sv-code-font',
  shellProfile: 'sv-shell-profile',
  visibleSessionCount: 'sv-visible-count',
  sessionMaxAgeDays: 'sv-max-age',
  sidebarMessageCount: 'sv-sidebar-message-count',
  navBackDepth: 'sv-nav-back-depth',
  terminalEngine: 'sv-terminal-engine',
  projectsRoot: 'sv-projects-root',
  mcpEmulation: 'sv-mcp-emulation',
  ideBasePort: 'sv-ide-base-port',
  desktopNotifications: 'sv-desktop-notifications',
  notifyAttention: 'sv-notify-attention',
  notifyFinished: 'sv-notify-finished',
  notifyQuietMinutes: 'sv-notify-quiet-minutes',
  notifyAgents: 'sv-notify-agents',
  agentTextComputer: 'sv-agent-text-computer',
  agentTextPhone: 'sv-agent-text-phone',
  notificationsNumber: 'sv-notifications-number',
  notificationsArchiveDays: 'sv-notifications-archive-days',
  notificationsDeleteDays: 'sv-notifications-delete-days',
  showContextUsage: 'sv-show-context-usage',
  quietSessions: 'sv-quiet-sessions',
  sessionPullRequests: 'sv-session-pull-requests',
  sessionLater: 'sv-session-later',
  scheduleConditions: 'sv-schedule-conditions',
  scheduleTemplates: 'sv-schedule-templates',
  offerOtherCli: 'sv-offer-other-cli',
  chatAttachments: 'sv-chat-attachments',
  commandSuggestions: 'sv-command-suggestions',
  skillUsage: 'sv-skill-usage',
  promptNavigation: 'sv-prompt-navigation',
  questionCards: 'sv-question-cards',
  chatSyntaxHighlighting: 'sv-chat-syntax-highlighting',
  overlappingPulls: 'sv-overlapping-pulls',
  warnAgentSetup: 'sv-warn-agent-setup',
  showOpenQuestions: 'sv-show-open-questions',
  agentsSeeScreen: 'sv-agents-see-screen',
  axiboardUsesScreen: 'sv-axiboard-uses-screen',
  agentSessions: 'sv-agent-sessions',
  agentSessionsMaxChildren: 'sv-agent-sessions-max-children',
  agentSessionsMaxDepth: 'sv-agent-sessions-max-depth',
  agentSessionsMaxRunning: 'sv-agent-sessions-max-running',
  agentSessionsQuotaPercent: 'sv-agent-sessions-quota',
  agentSessionsRead: 'sv-agent-sessions-read',
  agentSessionsGuard: 'sv-agent-sessions-guard',
  agentSessionsForbid: 'sv-agent-sessions-forbid',
  disabledHarnesses: 'sv-harness-toggle',
};
// editor-settings.js draws these, in the Editor tab, and WhoWorksSection.tsx the
// ones of settings-work.ts, with the catalog's own words (WhoWorksSection.test.tsx).
// VoiceSection draws those of settings-voice.ts the same way (VoiceSection.test.tsx).
const DRAWN_ELSEWHERE = new Set(['editorPrefs', 'languageServers', ...WORK_FIELDS.map((field) => field.key), ...VOICE_FIELDS.map((field) => field.key)]);

test('every setting of the catalog has its control in the panel, with its label', () => {
  for (const field of FIELDS) {
    if (DRAWN_ELSEWHERE.has(field.key)) continue;
    const id = PANEL_IDS[field.key];
    assert.ok(id, `${field.key}: no control of the panel is known for it`);
    assert.ok(panel.includes(id), `${field.key}: ${id} is not in the panel`);
    // The Notifications and Features tabs take their labels from the catalog itself.
    assert.ok(['notifications', 'features'].includes(field.tab) || panel.includes(field.label), `${field.key}: the label "${field.label}" is not in the panel`);
  }
});

test('the accent color is hidden with a theme that has its own, as it is drawn and as the theme changes', () => {
  assert.match(panel, /id="sv-accent-field" hidden=\{!accentShown\(appThemeValue\)}/);
  assert.match(panel, /if \(key === 'appTheme'\) \{[^}]*showAccentField\(value( as string)?\);/);
  assert.match(panel, /themeSelect\?\.addEventListener\('change', \(\) => \{[^}]*showAccentField\(themeSelect\.value\);/);
  const css = fs.readFileSync(srcPaths.file('public/style.css'), 'utf8');
  assert.match(css, /\.settings-field\[hidden] \{\s*display: none;/);
});

test('the panel has a pane for each tab of the desktop', () => {
  for (const tab of DESKTOP_TABS) assert.ok(panel.includes(`data-tab="${tab.key}"`), `no pane for ${tab.key}`);
});

test('each setting saves as it changes: no Save or Cancel, a Close', () => {
  assert.ok(!panel.includes('sv-save-btn'), 'the Save button is gone');
  assert.ok(!panel.includes('sv-cancel-btn'), 'the Cancel button is gone');
  assert.ok(panel.includes('sv-close-btn'), 'a Close button closes the page');
});
