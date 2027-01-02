// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a form says of the permissions of a start (views/unattended/start-permissions.ts) against what the launch gives it
// (src/main/agents/launch-policy.ts), for every CLI, folder, task and agent.
const paths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { agentPolicy, starterOf } = require(paths.file('src/main/agents/launch-policy.ts'));
const { resolveOptions } = require(paths.file('shared/src/session-config.ts'));
const { startPermissions } = require(paths.file('src/renderer/views/unattended/start-permissions.ts'));

const MODES = [{}, { permissionMode: 'default' }, { permissionMode: 'auto' }, { permissionMode: 'bypassPermissions' }, { dangerouslySkipPermissions: true }, { codexSandbox: 'read-only' }, { codexSandbox: 'danger-full-access' }, { codexApproval: 'never' }];
const CLIS = ['claude', 'codex', 'opencode'];

/** The choices a CLI has among these. */
const of = (cli, mode) => Object.fromEntries(Object.entries(mode).filter(([key]) => key in resolveOptions(cli)));

const STARTS = CLIS.flatMap((cli) => MODES.flatMap((folder) => MODES.flatMap((own) => [null, ...MODES].map((agent) => ({ cli, folder, own: of(cli, own), agent })))));

/** What the command line of the CLI gets of these options: the skip goes over the rest. */
function read(cli, { permissionMode, dangerouslySkipPermissions, codexSandbox, codexApproval }) {
  if (dangerouslySkipPermissions) return 'skips';
  if (cli === 'codex') return [codexSandbox, codexApproval].join();
  return cli === 'claude' ? String(permissionMode) : 'asks';
}

function launched({ cli, folder, own, agent }, by) {
  const options = resolveOptions(cli, folder, own);
  const profile = { cli, model: '', effort: '', permissions: agent ?? {} };
  const starter = starterOf({ scheduleId: 't' }, { by, permissions: by === 'user' ? (agent ?? {}) : {}, toolLimit: null });
  const given = agentPolicy({ options: { ...options, agentOverrides: own }, cli, profile, saved: null, starter }).options;
  return { given: read(cli, given), shown: read(cli, startPermissions({ cli, agent: agent ? profile : undefined, options, own })) };
}

test('the dialog of a task foresees the permissions its launch gives it, with an agent and without', () => {
  for (const start of STARTS) {
    const { given, shown } = launched(start, 'user');
    assert.equal(shown, given, JSON.stringify(start));
  }
});

/** A mode of Claude Code's that is chosen puts Dangerous Skip away with it, as the form does. */
const chosen = (own) => (own.permissionMode ? { ...own, dangerouslySkipPermissions: false } : own);

/** On Codex, in a folder in Bypass Approvals and Sandbox, these agents are no stricter than it: it stays, and the dialog cannot say so. */
const isAsWide = (agent) => agent?.codexApproval === 'never' || agent?.codexSandbox === 'danger-full-access';

const SILENT = /^(?:skips|bypassPermissions|danger-full-access)/;

test('a task whose prompt a session wrote runs without asking only where the dialog says it', () => {
  const unsaid = STARTS.filter(({ agent }) => !isAsWide(agent)).filter((start) => {
    const { given, shown } = launched({ ...start, own: chosen(start.own) }, 'session');
    return SILENT.test(given) && !SILENT.test(shown);
  });
  assert.deepEqual(unsaid, []);
});
