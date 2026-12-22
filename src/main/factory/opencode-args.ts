// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-args.ts: the command and the environment of one OpenCode run of the software factory. OpenCode judges the stages
// that only read (intake, spec, review, approve); a builder stays on Claude Code or Codex. The prompt goes to stdin.
//
// What a judge may do, verified with the real CLI (OpenCode 2.4.3, a free model, a throwaway folder and home; the spike is in
// specs/2026-12-18-software-factory-opencode-spike.md): the permission rules are an ordered list and the last match wins, the base
// allows everything, so a judge starts from `* deny` and allows only read, glob and grep. A denied action leaves the tool list
// (the model says it has no shell). The resource of a read is the path relative to the folder; a path outside it is checked as
// `external_directory` (denied by `* deny`, and allowed only for the folders the judge was given). `--standalone` makes the run
// take OPENCODE_CONFIG_CONTENT, and OPENCODE_DISABLE_PROJECT_CONFIG stops the repository's opencode.json, MCP servers and
// plugins from loading (without it a plugin in the repository ran its code). The title is given so OpenCode makes no second call
// to the provider to name the session. The key of the provider is only in the environment of the run.
//
// The user's own OpenCode config is another source of rules, and a later source wins (verified with `opencode debug agents` and a
// global config that allows the shell and edits for the build agent): the top-level `permissions` of this config sort before the
// agent layer of the user's file, so they lose to it. The same rules therefore go in the agent layer too (`agent.build.permission`,
// the object form) and the run names that agent; XDG_CONFIG_HOME and XDG_DATA_HOME point into the run's folder, so no global
// config, agent file, MCP server or plugin of the user is read, and nothing (the snapshots included, which are also off) is kept
// outside the folder that is removed after the run.

import type { FolderScan } from './opencode-folder';

/** One part of an OpenRouter id between slashes, and the variant after `#`. */
const SEGMENT = /^[\w.~+@:-]+$/;
const VARIANT = /^[\w.-]+$/;

/** Where secrets live in a project: a judge may not read them (a deny of `read` is matched on the path relative to the folder). */
const SECRET_READS = [
  '*.env', '*.env.*', '*.pem', '*.p12', '*.pfx', '*.key', '*.keystore', '*.jks', '*.envrc', '*id_rsa', '*id_dsa', '*id_ecdsa', '*id_ed25519',
  '*.npmrc', '*.netrc', '*.pypirc', '*.git-credentials', '*credentials.json',
];

/** The variables that may hold a credential: none of them goes to the run, whatever the app's own environment has. */
const SECRET_VARIABLE = /TOKEN|SECRET|PASSWORD|API_?KEY|CREDENTIAL|^GH_|^GITHUB_|^OPENROUTER_|^OPENCODE_/i;

/** What one run needs besides the spec. */
interface OpenCodeRun {
  model: string;
  /** OpenCode's own id of the session (`ses_...`): a second round of the same stage goes on in it. */
  sessionId: string;
  /** A database file of this run alone: the sessions of the factory never touch the user's own. */
  dbFile: string;
  /** The folder made for this run: its config and data folders are in it. */
  dir: string;
}

interface Rule {
  action: string;
  resource: string;
  effect: 'allow' | 'deny';
}

/** True for `openrouter/<id>` with an optional `#variant`: the only provider the factory sends a judge to; nothing that is a flag. */
function isOpenRouterModel(model: string): boolean {
  const [id = '', ...variants] = model.split('#');
  const [provider, first = '', ...rest] = id.split('/');
  return provider === 'openrouter' && variants.length <= 1 && /^[A-Za-z0-9~]/.test(first)
    && [first, ...rest].every((part) => SEGMENT.test(part)) && variants.every((variant) => VARIANT.test(variant));
}

/** The reason a model cannot be used, or null. */
function modelProblem(model: string): string | null {
  if (model === '') return 'Choose a model for OpenCode in the factory settings.';
  return isOpenRouterModel(model) ? null : `OpenCode runs only OpenRouter models (openrouter/<id>), not "${model.slice(0, 80)}".`;
}

/** An absolute folder as the resource of an `external_directory` rule: forward slashes, the whole tree under it. */
function folderTree(folder: string): string {
  const slashed = folder.replaceAll('\\', '/');
  let end = slashed.length;
  while (end > 0 && slashed.charAt(end - 1) === '/') end -= 1;
  return `${slashed.slice(0, end)}/**`;
}

/** The rules of a judge, in the order OpenCode applies them (the last match wins). */
function judgeRules(addDirs: string[], folder: FolderScan): Rule[] {
  const rule = (action: string, resource: string, effect: Rule['effect']): Rule => ({ action, resource, effect });
  return [
    rule('*', '*', 'deny'),
    rule('read', '*', 'allow'),
    rule('glob', '*', 'allow'),
    ...(folder.secrets.length === 0 ? [rule('grep', '*', 'allow')] : []),
    ...addDirs.map((dir) => rule('external_directory', folderTree(dir), 'allow')),
    ...folder.links.flatMap((link) => [rule('read', link, 'deny'), rule('read', `${link}/*`, 'deny')]),
    ...SECRET_READS.map((pattern) => rule('read', pattern, 'deny')),
  ];
}

type AgentPermission = Record<string, 'allow' | 'deny' | Record<string, 'allow' | 'deny'>>;

/** The rules in the object form of an agent's `permission`: each action with its patterns, in the order of their last rule. */
function agentPermission(rules: Rule[]): AgentPermission {
  const byAction = new Map<string, Map<string, Rule['effect']>>();
  for (const { action, resource, effect } of rules) {
    const patterns = byAction.get(action) ?? new Map<string, Rule['effect']>();
    patterns.delete(resource);
    patterns.set(resource, effect);
    byAction.set(action, patterns);
  }
  const permission: AgentPermission = {};
  for (const [action, patterns] of byAction) {
    const only = patterns.size === 1 ? patterns.get('*') : undefined;
    permission[action] = only ?? Object.fromEntries(patterns);
  }
  return permission;
}

/** The text of OPENCODE_CONFIG_CONTENT: the judge's rules, twice (see the header), and no snapshots; no key, no provider settings. */
function opencodeConfig(addDirs: string[], folder: FolderScan): string {
  const rules = judgeRules(addDirs, folder);
  return JSON.stringify({ permissions: rules, agent: { build: { permission: agentPermission(rules) } }, snapshot: false });
}

function opencodeArgs(run: OpenCodeRun): string[] {
  return ['run', '--standalone', '--format', 'json', '--archived', '--title', 'factory stage', '--agent', 'build', '-m', run.model, '--session', run.sessionId];
}

/** The environment of a run: the app's own, without any credential, plus the config, the database and the key of OpenRouter. */
function opencodeEnv(base: NodeJS.ProcessEnv, run: OpenCodeRun, config: string, key: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(base)) if (!SECRET_VARIABLE.test(name)) env[name] = value;
  return {
    ...env,
    OPENCODE_CONFIG_CONTENT: config,
    OPENCODE_DB: run.dbFile,
    XDG_CONFIG_HOME: `${run.dir}/config`,
    XDG_DATA_HOME: `${run.dir}/data`,
    OPENCODE_DISABLE_PROJECT_CONFIG: '1',
    OPENCODE_DISABLE_AUTOUPDATE: '1',
    OPENROUTER_API_KEY: key,
  };
}

export { agentPermission, judgeRules, modelProblem, opencodeArgs, opencodeConfig, opencodeEnv };
export type { OpenCodeRun, Rule };
