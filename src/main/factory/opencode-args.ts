// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-args.ts: the command and the environment of one OpenCode run of the software factory: a judge of the stages that only
// read (intake, spec, review, approve), or the builder. The prompt goes to stdin.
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
//
// The builder (specs/2026-12-18-software-factory-multi-provider.md, AC-12 and AC-13) edits and commits in its worktree, so it is
// allowed `edit` and `shell`, without `--auto`: with rules that only allow or deny, no run waited for a permission (verified).
// The shell patterns stop a push, `gh`, and changes to remotes and git config also inside `sh -c`, `env` or `git -C`; they read
// the text of the command only, so a script or a variable can still hide one. git itself then refuses every transport
// (GIT_ALLOW_PROTOCOL=none), which a command can undo: a barrier against mistakes, not against an attacker. The engine checks
// the remote and the git config after the run (builder-guard.ts). The shell reads and writes outside the worktree: there is no
// system sandbox. The key of OpenRouter is not in the builder's environment: it gets a proxy of the app (opencode-proxy.ts).
// The run goes through the user's login shell, whose startup files and env files may export any credential again, so the
// environment is cleared once more after them (keptFromShell; a POSIX shell only, not PowerShell or cmd).

import { isPosixShell } from '../shell-profiles';
import type { Launch } from '../shell-run';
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
  /** The builder keeps its session: it is not archived. */
  builder?: boolean;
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

/** Shell commands a builder may not run; `*` stands for any text, spaces and slashes included. */
const SHELL_DENIES = [
  'git push', 'git push *', 'gh', 'gh *', 'git remote *', 'git config *', 'ssh *',
  '*git*push*', '*git*send-pack*', '*git*remote*', '*git*config*', '*ssh *', '*/gh *', `*'gh *`, '*"gh *', '* gh *',
];

/**
 * Paths a builder may not edit with the file tools: git's data, the folders that configure the checks and the agents, and a whole
 * worktree, its own (`.`) or one by its absolute path. OpenCode has a tool that removes a worktree with the work in it, and asks
 * for an edit of its folder first (2.6.7, verified); a file outside is held by `external_directory` already.
 */
const EDIT_DENIES = ['.git', '.git/*', '.github/*', '.githooks/*', '.claude/*', '.codex/*', '.', '/*', '*:/*'];

/** The rules of a builder, in the order OpenCode applies them: read, search, edit and run; nothing that pushes, no other tool. */
function builderRules(addDirs: string[], folder: FolderScan): Rule[] {
  const rule = (action: string, resource: string, effect: Rule['effect']): Rule => ({ action, resource, effect });
  const links = folder.links.flatMap((link) => [link, `${link}/*`]);
  return [
    rule('*', '*', 'deny'),
    ...['read', 'glob', 'grep', 'edit', 'shell'].map((action) => rule(action, '*', 'allow')),
    ...addDirs.map((dir) => rule('external_directory', folderTree(dir), 'allow')),
    ...links.flatMap((link) => [rule('read', link, 'deny'), rule('edit', link, 'deny')]),
    ...SECRET_READS.map((pattern) => rule('read', pattern, 'deny')),
    ...SHELL_DENIES.map((pattern) => rule('shell', pattern, 'deny')),
    // The job folder is read, and the engine alone writes it.
    ...[...EDIT_DENIES, ...addDirs.map((dir) => folderTree(dir).slice(0, -1))].map((pattern) => rule('edit', pattern, 'deny')),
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

/** The rules twice (see the header), and no snapshots. */
const configOf = (rules: Rule[]) => ({ permissions: rules, agent: { build: { permission: agentPermission(rules) } }, snapshot: false });

/** The text of OPENCODE_CONFIG_CONTENT of a judge: its rules; no key, no provider settings. */
function opencodeConfig(addDirs: string[], folder: FolderScan): string {
  return JSON.stringify(configOf(judgeRules(addDirs, folder)));
}

/** The same of a builder: its rules, and OpenRouter reached at `baseURL` (the app's proxy). */
function builderConfig(addDirs: string[], folder: FolderScan, baseURL: string): string {
  return JSON.stringify({ ...configOf(builderRules(addDirs, folder)), providers: { openrouter: { settings: { baseURL } } } });
}

function opencodeArgs(run: OpenCodeRun): string[] {
  const kept = run.builder === true ? [] : ['--archived'];
  return ['run', '--standalone', '--format', 'json', ...kept, '--title', 'factory stage', '--agent', 'build', '-m', run.model, '--session', run.sessionId];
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

/**
 * The environment of a builder: a run's, with git's transports off, no prompt for a password, no login of `gh`, and no proxy
 * between it and the app's own on the loopback. `token` stands where the key of OpenRouter would be.
 */
function builderEnv(base: NodeJS.ProcessEnv, run: OpenCodeRun, config: string, token: string): NodeJS.ProcessEnv {
  const direct = [base.NO_PROXY ?? base.no_proxy, '127.0.0.1'].filter(Boolean).join(',');
  return {
    ...opencodeEnv(base, run, config, token),
    GIT_ALLOW_PROTOCOL: 'none',
    GIT_TERMINAL_PROMPT: '0',
    GH_CONFIG_DIR: `${run.dir}/gh`,
    NO_PROXY: direct,
    no_proxy: direct,
  };
}

/** The variables of a builder's environment that must reach OpenCode as they are, whatever the shell's files say. */
const RESTORED = [
  'OPENROUTER_API_KEY', 'OPENCODE_CONFIG_CONTENT', 'OPENCODE_DB', 'OPENCODE_DISABLE_PROJECT_CONFIG', 'OPENCODE_DISABLE_AUTOUPDATE',
  'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'GIT_ALLOW_PROTOCOL', 'GIT_TERMINAL_PROMPT', 'GH_CONFIG_DIR', 'NO_PROXY', 'no_proxy',
];

/** Unsets every variable that may hold a credential, whatever set it. */
const UNSET_SECRETS = `for v in $(command awk 'BEGIN { for (n in ENVIRON) if (n ~ /^[A-Za-z_][A-Za-z0-9_]*$/ && toupper(n) ~ /${SECRET_VARIABLE.source}/) print n }'); do unset "$v"; done; `;

/**
 * How a builder is started so that nothing the shell reads on the way gives it a credential: after those files the credentials
 * are unset and the run's own variables are set again, from copies under names no file would use (so no value, the token of the
 * proxy included, is on the command line).
 */
function keptFromShell(env: NodeJS.ProcessEnv, launch: Launch | null): { env: NodeJS.ProcessEnv; launch: Launch | null } {
  if (!isPosixShell(launch?.shell)) return { env, launch };
  const copies = RESTORED.map((name, at) => ({ name, copy: `AXIBOARD_KEPT_${at}`, value: env[name] }));
  const restore = copies.map(({ name, copy }) => `export ${name}="$${copy}"; `).join('');
  const prefix = `${launch?.accountPrefix ?? ''}${UNSET_SECRETS}${restore}unset ${copies.map(({ copy }) => copy).join(' ')}; `;
  return {
    env: { ...env, ...Object.fromEntries(copies.map(({ copy, value }) => [copy, value])) },
    launch: { ...launch, accountPrefix: prefix },
  };
}

export { keptFromShell, agentPermission, builderConfig, builderEnv, builderRules, judgeRules, modelProblem, opencodeArgs, opencodeConfig, opencodeEnv };
export type { OpenCodeRun, Rule };
