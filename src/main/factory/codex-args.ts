// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// codex-args.ts: the arguments of one headless Codex run of the software factory (`codex exec`). The prompt is not an
// argument: it goes to stdin (the trailing `-`). Nothing is read from the user's Codex configuration (`--ignore-user-config`):
// the permissions, the network, the approvals, the web search and the skills are all set here, with `-c` (verified against
// codex 0.177.4 on macOS, see the factory's Codex study).
//
// A judge only reads: a permission profile gives it the working folder, the job folder and the folders it was given, with
// `.env` files denied, no network and no write. (`--sandbox read-only` alone would let it read the whole disk, credentials
// included.) A builder writes in its worktree and, in the git folder of the repository, only what a commit in a linked
// worktree needs (the worktree's own folder, the objects, the job branches, packed refs): it cannot change the
// configuration, the hooks or any other branch, and the network is off, so it can never push. A round after the first
// resumes the builder's thread: `resume` takes neither a folder nor a sandbox, so the same profile is defined again.

import type { AgentStageSpec } from './agent-stage';

/** Where the git data of a builder's worktree is. */
interface GitLayout {
  /** The repository's own git folder (`git rev-parse --git-common-dir`), absolute. */
  commonDir: string;
  /** The git folder of the linked worktree (`git rev-parse --git-dir`), absolute. */
  gitDir: string;
  /** The path of the commit signing key, when it is a file the builder must read; '' otherwise. */
  signingKey: string;
}

/** What the arguments need besides the spec: the files of the run and the places of this computer. */
interface CodexContext {
  /** The JSON schema of the answer, in a file (`--output-schema` takes a path). */
  schemaFile: string;
  /** Where the CLI writes its last message. */
  lastFile: string;
  /** The folders of the codex program, as it is started and where it really is: the sandbox starts it again. */
  binaryDirs: string[];
  home: string;
  codexHome: string;
  /** The app's data folder (its database, settings, remote access and tunnels, and `factory/`, where the worktrees are); null when it is not known. */
  dataDir: string | null;
  /** The variables of the project that commands run by the model get (the rest of the environment is cut to the core). */
  commandEnv: Record<string, string>;
  /** The builder's git folders; a builder cannot commit without it. */
  layout: GitLayout | null;
}

type Toml = string | { [key: string]: Toml };

/** The prefix of the branches of the jobs (`job/<id>`): a builder may write only under it. */
const JOB_BRANCH_PREFIX = 'job';
const EFFORTS: readonly string[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const ENV_NAME = /^[A-Za-z_]\w*$/;

/** A value as TOML text, as `-c key=value` reads it: strings quoted, tables inline. */
function tomlOf(value: Toml): string {
  if (typeof value === 'string') return JSON.stringify(value);
  const entries = Object.entries(value).map(([key, inner]) => JSON.stringify(key) + '=' + tomlOf(inner));
  return '{' + entries.join(', ') + '}';
}

const override = (key: string, value: string): string[] => ['-c', `${key}=${value}`];

/** The access of a judge: its working folder, and the folders it was given, to read; the `.env` files denied. */
function judgeFilesystem(spec: AgentStageSpec, ctx: CodexContext): Toml {
  const reads = [...new Set([...spec.addDirs, ...ctx.binaryDirs])];
  return {
    ':minimal': 'read',
    ':workspace_roots': { '.': 'read', '**/.env': 'none', '**/.env.*': 'none' },
    ...Object.fromEntries(reads.map((folder) => [folder, 'read'])),
  };
}

/** What a builder may write in the git folder of the repository, for a commit in its linked worktree. */
function gitWrites(layout: GitLayout): [string, string][] {
  const { commonDir, gitDir } = layout;
  return [
    gitDir,
    `${commonDir}/objects`,
    `${commonDir}/refs/heads/${JOB_BRANCH_PREFIX}`,
    `${commonDir}/logs/refs/heads/${JOB_BRANCH_PREFIX}`,
    `${commonDir}/packed-refs`,
    `${commonDir}/packed-refs.lock`,
  ].map((folder) => [folder, 'write']);
}

/** Where credentials live in the home folder: tools, clouds and the other coding agents (a prompt-injected spec could commit what it reads). */
const HOME_SECRETS = [
  '.aws', '.config/gh', '.netrc', '.gnupg', '.npmrc',
  '.claude', '.claude.json', '.git-credentials', '.docker', '.kube', '.config/gcloud', '.local/share/opencode', '.config/opencode',
];

/** Where credentials live: the builder may not read them (a signing key file is read again after its folder is denied). */
function deniedReads(ctx: CodexContext): [string, string][] {
  const denied = (name: string): [string, string] => [`${ctx.home}/${name}`, 'none'];
  const key: [string, string][] = ctx.layout?.signingKey ? [[ctx.layout.signingKey, 'read']] : [];
  return [denied('.ssh'), ...key, ...HOME_SECRETS.map(denied), [ctx.codexHome, 'none']];
}

/**
 * The app's own data folder, closed to a builder: the database, the settings, the remote access and the tunnels are in it, and a
 * prompt-injected spec could read what it holds. `factory/` is opened again (a deeper path wins), because the worktree of the job
 * and the job folders are in it. What the app puts in the data folder later is closed too.
 */
function appDataRules(dataDir: string | null): [string, string][] {
  return dataDir === null ? [] : [[dataDir, 'none'], [`${dataDir}/factory`, 'read']];
}

/** The access of a builder: everything readable, its worktree and temporary folder writable, the git writes of a commit. */
function builderFilesystem(ctx: CodexContext): Toml {
  const writes = ctx.layout === null ? [] : gitWrites(ctx.layout);
  return Object.fromEntries([[':root', 'read'], [':workspace_roots', 'write'], [':tmpdir', 'write'], ...writes, ...deniedReads(ctx), ...appDataRules(ctx.dataDir)]);
}

/** The `-c` that define and choose the permission profile of the run. */
function profile(spec: AgentStageSpec, ctx: CodexContext): string[] {
  const judge = spec.mode === 'judge';
  const name = judge ? 'judge' : 'builder';
  return [
    ...override('default_permissions', JSON.stringify(name)),
    ...override(`permissions.${name}.filesystem`, tomlOf(judge ? judgeFilesystem(spec, ctx) : builderFilesystem(ctx))),
    ...override(`permissions.${name}.network.enabled`, 'false'),
  ];
}

/** The variables of the project, as the commands of the run get them (a name that is not a variable name is left out). */
function commandEnv(env: Record<string, string>): string[] {
  const named = Object.entries(env).filter(([name]) => ENV_NAME.test(name));
  return named.length === 0 ? [] : override('shell_environment_policy.set', tomlOf(Object.fromEntries(named)));
}

/** What every run has: the output as events, no user configuration, no approvals, no web, no skills, the environment cut to the core, the answer's schema. */
function common(spec: AgentStageSpec, ctx: CodexContext): string[] {
  return [
    '--json', '--ignore-user-config',
    ...(spec.model === '' ? [] : ['-m', spec.model]),
    ...(spec.effort !== undefined && EFFORTS.includes(spec.effort) ? override('model_reasoning_effort', JSON.stringify(spec.effort)) : []),
    ...override('approval_policy', '"never"'),
    ...override('web_search', '"disabled"'),
    ...override('skills.include_instructions', 'false'),
    ...override('shell_environment_policy.inherit', '"core"'),
    ...commandEnv(ctx.commandEnv),
    '--output-schema', ctx.schemaFile, '-o', ctx.lastFile,
  ];
}

/** The arguments of `codex` (after the program) for the run: a judge, a builder's first round, or a later round. */
function codexArgs(spec: AgentStageSpec, ctx: CodexContext): string[] {
  const options = common(spec, ctx);
  const permissions = profile(spec, ctx);
  if (spec.mode === 'judge') return ['exec', ...options, '--ephemeral', '--skip-git-repo-check', '-C', spec.cwd, ...permissions, '-'];
  if (spec.resume) return ['exec', 'resume', ...options, ...permissions, spec.resume, '-'];
  return ['exec', ...options, '-C', spec.cwd, ...permissions, '-'];
}

export { codexArgs, JOB_BRANCH_PREFIX };
export type { CodexContext, GitLayout };
