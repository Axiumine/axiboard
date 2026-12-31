// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the check before an agent's start asks of the app (agents/preflight.ts), faked, for test/agent-preflight*.test.js.
const paths = require('../../testing/paths');

const { createAgentStartCheck } = require(paths.file('src/main/agents/preflight'));

const PROJECT = '/work/fernwood-shop';

const profileOf = (more = {}) => ({ id: 'a1', name: 'Reviewer', status: 'active', approved: true, cli: 'claude', model: '', effort: '', claudeConfigDir: '', ...more });
const requestOf = (more = {}) => ({ profileId: 'a1', projectId: 'p1', projectPath: PROJECT, ...more });
const folderOf = (more = {}) => ({ projectAccount: null, envFiles: [], hasPreLaunch: false, shell: '/bin/zsh', ...more });
const reading = (sessionPercent = 10, weekPercent = 10, resetsAt = null) => ({ sessionPercent, weekPercent, resetsAt });

/** A check over an app where everything is in order; `over` changes one part of it. */
function setUp({ profile = profileOf(), folder = folderOf(), ...over } = {}) {
  const asked = { billing: [], usage: [], folder: [] };
  const check = createAgentStartCheck({
    profile: (id) => (profile && id === profile.id ? profile : null),
    isCliEnabled: () => true,
    presence: async () => 'found',
    folderExists: () => true,
    folder: async (projectId, projectPath) => {
      asked.folder.push([projectId, projectPath]);
      return folder;
    },
    accounts: { has: (id) => !id.startsWith('/gone'), label: (id) => `label:${id}`, signedIn: () => true, lastUsedIn: (where) => (where === '/users/demo' ? 'home-account' : 'shell-account') },
    billing: async (question) => {
      asked.billing.push(question);
      return { billing: 'subscription', hasKey: false };
    },
    usage: async (cli, projectId, account) => {
      asked.usage.push([cli, projectId, account]);
      return reading();
    },
    codexAuthMode: () => 'chatgpt',
    codexEfforts: () => null,
    home: '/users/demo',
    ...over,
  });
  return { check, asked };
}

const codesOf = (answer) => answer.problems.map(({ level, code }) => `${level}:${code}`);

module.exports = { PROJECT, profileOf, requestOf, folderOf, reading, setUp, codesOf };
