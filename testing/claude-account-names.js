// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// main.ts's names for the Claude accounts (claude-accounts.ts), for the tests
// that run pieces of it: one account, ~/.claude of `home`, and nothing looks at
// the processes of their sessions.
const srcPaths = require('./paths');

function claudeAccountNames(/** @type {{ home?: string, projectsDir?: string }} */ { home, projectsDir } = {}) {
  /** @type {typeof import('../src/main/claude-accounts')} */
  const { createClaudeAccounts } = require(srcPaths.file('claude-accounts'));
  /** @type {Record<string, unknown>} */
  const settings = {};
  /** @type {typeof import('../src/main/shell-profiles')} */
  const shells = require(srcPaths.file('shell-profiles'));
  const claudeAccounts = createClaudeAccounts({
    getSetting: (key) => settings[key] ?? null,
    setSetting: (key, value) => {
      settings[key] = value;
    },
    env: {},
    defaultProjectsDir: projectsDir,
    ...(home ? { home } : {}),
  });
  return {
    claudeAccounts,
    claudeConfigFiles: () => claudeAccounts.ids().map(claudeAccounts.configFile),
    accountWatch: { watch() {} },
    claudeAccountPrefix: shells.claudeAccountPrefix,
    claudeConversationPrefix: shells.claudeConversationPrefix,
    stopProjectsWatcher() {},
  };
}

module.exports = { claudeAccountNames };
