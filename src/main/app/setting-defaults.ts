// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The values a setting has until it is saved (settings-model.js has the
// catalog; resolve-effective-settings.js lays the saved ones over these).
// Moved from main.js unchanged.
import { usualVoiceKeys } from '../../common/voice-choices';

export const SETTING_DEFAULTS = {
  permissionMode: null,
  dangerouslySkipPermissions: false,
  worktree: false,
  worktreeName: '',
  chrome: false,
  preLaunchCmd: '',
  addDirs: '',
  // Claude's model and effort. Empty leaves the choice to claude.
  model: '',
  effort: '',
  visibleSessionCount: 5,
  sidebarWidth: 340,
  sidebarMessageCount: true,
  appTheme: 'axiboard',
  uiFont: 'default',
  codeFont: 'default',
  mcpEmulation: false,
  // The first port of the sessions' IDE servers in the IDE bridge (mcp-bridge.ts).
  ideBasePort: 49746,
  desktopNotifications: true,
  shellProfile: 'auto',
  // Sessions that start sessions: on, and how far they may go (settings-model.js has the limits).
  agentSessions: true,
  agentSessionsMaxChildren: 6,
  agentSessionsMaxDepth: 2,
  agentSessionsMaxRunning: 10,
  // The usage percent from which they start none; 0 for no such limit.
  agentSessionsQuotaPercent: 0,
  // What a session may read of others: its squad, its project or all of them.
  agentSessionsRead: 'squad',
  // The command guard of the Claude sessions they start (agent-guard.js): off,
  // and its rules empty for the built-in list.
  agentSessionsGuard: false,
  agentSessionsForbid: '',
  // Who does the work (settings-work.ts): the local model for reasoning, and
  // for the started sessions nobody, which is what their folder's settings say.
  workReasoningProvider: 'local',
  workReasoningModel: '',
  workReasoningEffort: '',
  workSessionsProvider: '',
  workSessionsModel: '',
  workSessionsEffort: '',
  voiceShortcut: usualVoiceKeys(process.platform),
  // Codex equivalents of the permission settings above. Kept separate because
  // the vocabularies do not map: codex has no permission modes, and Claude has
  // no sandbox policy. An empty value means "leave it to codex's own config".
  // The app starts on workspace-write: a project's attached folders only reach
  // codex under that sandbox, and read-only sessions cannot do the work.
  codexSandbox: 'workspace-write',
  codexApproval: '',
  codexModel: '',
  codexEffort: '',
  // The loader maps the `0 && (module.exports = ...)` it adds onto this closing line, which no test can run.
  /* c8 ignore next */
};
