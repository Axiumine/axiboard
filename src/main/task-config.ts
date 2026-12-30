// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parse, printParseErrorCode } from 'jsonc-parser';
import type { ParseError } from 'jsonc-parser';
import dotenv from 'dotenv';
import { codeOf, fieldsOf, messageOf, isList, textOr } from '../common/unknown-values';
import { present } from '../common/present';

export const TASKS_RELATIVE_PATH = path.join('.vscode', 'tasks.json');

/** A value read from a tasks.json file, before it is checked. */
type Json = Record<string, unknown>;

/** The editor-style variable context a task string is expanded in. */
export interface TaskContext {
  workspaceFolder: string;
  userHome?: string | undefined;
  env?: Record<string, string | null | undefined>;
  readFile?: (file: string, encoding: 'utf8') => string;
  fallbackWorkspaceFolder?: string | undefined;
}

export interface TaskPresentation {
  [key: string]: unknown;
}

/** One task as the task manager and the menu use it. */
export interface NormalizedTask {
  label: string;
  type: string;
  detail: string;
  dependsOn: string[];
  dependsOrder: 'sequence' | 'parallel';
  isBackground: boolean;
  cwd: string;
  env: Record<string, string | null>;
  /** The env file, and the variables whose values are read from it: secrets, never to be shown. */
  envFile?: { path: string; names: string[] };
  presentation: TaskPresentation;
  problemMatcher: unknown;
  supported: boolean;
  error?: string;
  executable?: string;
  args?: string[];
  useShell?: boolean;
}

export interface TaskSource {
  filePath: string;
  inherited: boolean;
  parentPath?: string;
}

export interface TaskGraphNode {
  task: NormalizedTask;
  dependencies: TaskGraphNode[];
}

export interface LoadTasksOptions {
  workspaceFolder: string;
  filePath?: string;
  userHome?: string | undefined;
  env?: TaskContext['env'];
  readFile?: TaskContext['readFile'];
  fallbackWorkspaceFolder?: string | undefined;
  platform?: NodeJS.Platform;
}

export interface LoadProjectTasksOptions extends Partial<LoadTasksOptions> {
  parentPath?: string | null;
}

type TaskError = Error & { unsupportedVariable?: boolean };

function isRecord(value: unknown): value is Json {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function platformKey(platform: NodeJS.Platform = process.platform): 'osx' | 'windows' | 'linux' {
  if (platform === 'darwin') return 'osx';
  if (platform === 'win32') return 'windows';
  return 'linux';
}

function mergeOptions(...values: unknown[]): Json {
  const result: Json = {};
  for (const value of values) {
    if (!isRecord(value)) continue;
    const previousEnv = result.env;
    Object.assign(result, value);
    if (value.env || previousEnv) {
      result.env = { ...(isRecord(previousEnv) ? previousEnv : {}), ...(isRecord(value.env) ? value.env : {}) };
    }
  }
  return result;
}

function mergeConfig(base: Json, override: unknown): Json {
  if (!isRecord(override)) return { ...base };
  return {
    ...base,
    ...override,
    options: mergeOptions(base.options, override.options),
    presentation: {
      ...(isRecord(base.presentation) ? base.presentation : {}),
      ...(isRecord(override.presentation) ? override.presentation : {}),
    },
  };
}

function valueOf(value: unknown): unknown {
  if (isRecord(value) && 'value' in value) return value.value;
  return value;
}

/** expandString for a value known to be a string. */
function expandText(value: string, context: TaskContext): string {
  const variables: Record<string, string> = {
    workspaceFolder: context.workspaceFolder,
    workspaceFolderBasename: path.basename(context.workspaceFolder),
    userHome: context.userHome || os.homedir(),
    pathSeparator: path.sep,
    '/': path.sep,
    cwd: context.workspaceFolder,
  };

  return value.replace(/\$\{([^}]+)}/g, (match: string, name: string) => {
    if (Object.hasOwn(variables, name)) return present(variables[name], 'task variable');
    if (name.startsWith('env:')) return context.env?.[name.slice(4)] ?? '';
    const error: TaskError = new Error(`Unsupported task variable ${match}`);
    error.unsupportedVariable = true;
    throw error;
  });
}

/** A string with its task variables filled in; any other value as it is. */
export function expandString(value: unknown, context: TaskContext): unknown {
  return typeof value === 'string' ? expandText(value, context) : value;
}

function expandValue(value: unknown, context: TaskContext): unknown {
  if (isList(value)) return value.map((item) => expandValue(item, context));
  if (isRecord(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, expandValue(item, context)]));
  }
  return expandString(value, context);
}

export function parseJsonc(text: string, filePath = 'tasks.json'): Json {
  const errors: ParseError[] = [];
  const document: unknown = parse(text, errors, { allowTrailingComma: true, disallowComments: false });
  if (errors.length) {
    const first = present(errors[0], 'parse error');
    throw new Error(`${filePath}: ${printParseErrorCode(first.error)} at offset ${first.offset}`);
  }
  if (!isRecord(document)) {
    throw new Error(`${filePath}: expected a JSON object`);
  }
  return document;
}

function loadEnvFile(envFile: unknown, context: TaskContext, readFile: (file: string, encoding: 'utf8') => string = fs.readFileSync): { values: Record<string, string>; filePath?: string } {
  if (!envFile) return { values: {} };
  const expanded = expandText(textOr(envFile), context);
  const filePath = path.isAbsolute(expanded) ? expanded : path.resolve(context.workspaceFolder, expanded);
  try {
    return { values: dotenv.parse(readFile(filePath, 'utf8')), filePath };
  } catch (error) {
    if (codeOf(error) === 'ENOENT' && context.fallbackWorkspaceFolder) {
      const fallbackContext = { ...context, workspaceFolder: context.fallbackWorkspaceFolder };
      const fallbackExpanded = expandText(textOr(envFile), fallbackContext);
      const fallbackPath = path.isAbsolute(fallbackExpanded) ? fallbackExpanded : path.resolve(context.fallbackWorkspaceFolder, fallbackExpanded);
      try {
        return { values: dotenv.parse(readFile(fallbackPath, 'utf8')), filePath: fallbackPath };
      } catch {
        // The parent's file cannot be read either: the first failure is the one to tell.
      }
    }
    throw new Error(`Could not read task env file ${filePath}: ${messageOf(error)}`, { cause: error });
  }
}

/** Is a value of options.env written with a variable of the env file? */
function usesFile(value: unknown, fileEnv: Record<string, string>): boolean {
  return typeof value === 'string' && [...value.matchAll(/\$\{env:([^}]+)}/g)].some(([found]) => Object.hasOwn(fileEnv, found.slice('${env:'.length, -1)));
}

/** The variables a task sets, the context its other strings are expanded in, and what came from its env file. */
function taskEnv(envFile: unknown, options: Json, context: TaskContext) {
  const base: TaskContext = { ...context, env: { ...(context.env || process.env) } };
  const { values: fileEnv, filePath } = loadEnvFile(envFile, base, context.readFile);
  const own = isRecord(options.env) ? options.env : {};
  const env: Record<string, string | null> = {};
  for (const [name, value] of Object.entries({ ...fileEnv, ...own })) {
    env[name] = value === null ? null : String(expandValue(value, { ...base, env: { ...base.env, ...fileEnv } }));
  }
  const names = Object.keys(env).filter((name) => (Object.hasOwn(own, name) ? usesFile(own[name], fileEnv) : true));
  return {
    env,
    variableContext: { ...base, env: { ...base.env, ...fileEnv, ...env } },
    fromFile: filePath && names.length ? { envFile: { path: filePath, names } } : {},
  };
}

function normalizeArgs(args: unknown, context: TaskContext): string[] {
  if (args == null) return [];
  if (!isList(args)) throw new Error('Task args must be an array');
  return args.map((arg) => String(expandValue(valueOf(arg), context)));
}

/** A task's type as text: what is no text is written out, so it names no type that runs. */
function typeName(declared: unknown): string {
  return typeof declared === 'string' ? declared : JSON.stringify(declared);
}

/** A task with what its platform, and the file for every task, say over it. */
function layeredTask(rawTask: unknown, root: Json, platform: string): { task: Json; options: Json; presentation: TaskPresentation } {
  const rootWithPlatform = mergeConfig(root, root[platform]);
  const raw: Json = isRecord(rawTask) ? rawTask : {};
  const task = mergeConfig(raw, raw[platform]);
  const options = mergeOptions(rootWithPlatform.options, task.options);
  const presentation: TaskPresentation = {
    ...(isRecord(rootWithPlatform.presentation) ? rootWithPlatform.presentation : {}),
    ...(isRecord(task.presentation) ? task.presentation : {}),
  };
  return { task, options, presentation };
}

function taskLabel(task: Json): string {
  const label = task.label || task.taskName;
  if (!label || typeof label !== 'string') throw new Error('Every task must have a string label');
  return label;
}

/** A task's type, `compound` for one that only runs others. */
function taskType(task: Json, dependsOn: string[]): string {
  const type = typeName(task.type || (task.command != null ? 'shell' : 'compound'));
  const compound = type === 'compound' || (task.command == null && dependsOn.length > 0 && type !== 'npm');
  return compound ? 'compound' : type;
}

function npmTask(normalized: NormalizedTask, task: Json, variableContext: TaskContext): NormalizedTask {
  const script = valueOf(task.script || task.command);
  if (!script) throw new Error(`Task "${normalized.label}" is missing its npm script`);
  normalized.type = 'npm';
  normalized.executable = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const npmArgs = ['run', expandText(textOr(script), variableContext)];
  normalized.args = npmArgs;
  const extraArgs = normalizeArgs(task.args, variableContext);
  if (extraArgs.length) npmArgs.push('--', ...extraArgs);
  normalized.useShell = true;
  return normalized;
}

/** The program a command names, of the parent checkout when a worktree does not have it. */
function executableOf(command: unknown, context: TaskContext, variableContext: TaskContext): string {
  const executable = expandText(String(command), variableContext);
  if (!context.fallbackWorkspaceFolder || !path.isAbsolute(executable) || fs.existsSync(executable)) return executable;
  const fallbackExecutable = expandText(String(command), {
    ...variableContext,
    workspaceFolder: context.fallbackWorkspaceFolder,
  });
  return fs.existsSync(fallbackExecutable) ? fallbackExecutable : executable;
}

/** A task that runs a command, in a shell or by itself; of any other type it is not run. */
function commandTask(normalized: NormalizedTask, task: Json, context: TaskContext, variableContext: TaskContext): NormalizedTask {
  const { type, label } = normalized;
  if (type !== 'shell' && type !== 'process') {
    normalized.supported = false;
    normalized.error = `Task type "${type}" is not supported yet`;
    return normalized;
  }

  const command = valueOf(task.command);
  if (command == null || command === '') throw new Error(`Task "${label}" is missing its command`);
  normalized.executable = executableOf(command, context, variableContext);
  normalized.args = normalizeArgs(task.args, variableContext);
  normalized.useShell = type === 'shell';
  return normalized;
}

export function normalizeTask(rawTask: unknown, root: Json, context: TaskContext, key?: string): NormalizedTask {
  const { task, options, presentation } = layeredTask(rawTask, root, key || platformKey());
  const label = taskLabel(task);
  const { env, variableContext, fromFile } = taskEnv(options.envFile || task.envFile, options, context);

  const dependsOn = task.dependsOn == null ? [] : [task.dependsOn].flat().map(String);
  const type = taskType(task, dependsOn);
  const cwdValue = options.cwd || context.workspaceFolder;
  const cwd = path.resolve(context.workspaceFolder, expandText(textOr(cwdValue), variableContext));

  const normalized: NormalizedTask = {
    label,
    type,
    detail: typeof task.detail === 'string' ? expandText(task.detail, variableContext) : '',
    dependsOn,
    dependsOrder: task.dependsOrder === 'sequence' ? 'sequence' : 'parallel',
    isBackground: task.isBackground === true,
    cwd,
    env,
    ...fromFile,
    presentation,
    problemMatcher: task.problemMatcher,
    supported: true,
  };

  if (type === 'compound') return normalized;
  if (type === 'npm') return npmTask(normalized, task, variableContext);
  return commandTask(normalized, task, context, variableContext);
}

// Editor-context variables (${file}, ${relativeFile}, ${lineNumber}, ...) have no
// value outside a focused editor, so a headless run can never resolve them. Keep
// that task visible but unrunnable instead of failing the whole file with it.
function unsupportedTask(raw: Json, label: string, cwd: string, message: string): NormalizedTask {
  const detail = typeof raw.detail === 'string' && !raw.detail.includes('${') ? raw.detail : '';
  return {
    label,
    type: 'shell',
    detail,
    dependsOn: [],
    dependsOrder: 'parallel',
    isBackground: false,
    cwd,
    env: {},
    presentation: isRecord(raw.presentation) ? raw.presentation : {},
    problemMatcher: undefined,
    supported: false,
    error: message,
  };
}

export function loadTasksFromText(text: string, options: LoadTasksOptions): NormalizedTask[] {
  const workspaceFolder = path.resolve(options.workspaceFolder);
  const filePath = options.filePath || path.join(workspaceFolder, TASKS_RELATIVE_PATH);
  const root = parseJsonc(text, filePath);
  if (root.version && root.version !== '2.0.0') {
    throw new Error(`${filePath}: only tasks.json version 2.0.0 is supported`);
  }
  if (!isList(root.tasks)) throw new Error(`${filePath}: expected a tasks array`);

  const context: TaskContext = {
    workspaceFolder,
    userHome: options.userHome,
    env: options.env || process.env,
    readFile: options.readFile || fs.readFileSync,
    fallbackWorkspaceFolder: options.fallbackWorkspaceFolder,
  };
  const key = platformKey(options.platform);
  const tasks = root.tasks.map((rawTask): NormalizedTask => {
    try {
      return normalizeTask(rawTask, root, context, key);
    } catch (error) {
      const raw: Json = isRecord(rawTask) ? rawTask : {};
      const label = raw.label || raw.taskName;
      // Without a label there is no row to degrade into, so let it fail the file.
      if (!fieldsOf(error).unsupportedVariable || !label || typeof label !== 'string') throw error;
      return unsupportedTask(raw, label, workspaceFolder, messageOf(error));
    }
  });
  const duplicate = tasks.find((task, index) => tasks.findIndex((other) => other.label === task.label) !== index);
  if (duplicate) throw new Error(`${filePath}: duplicate task label "${duplicate.label}"`);
  return tasks;
}

export function worktreeParentPath(workspaceFolder: string): string | null {
  const marker = `${path.sep}.claude${path.sep}worktrees${path.sep}`;
  const markerIndex = workspaceFolder.indexOf(marker);
  if (markerIndex === -1) return null;
  const branchPart = workspaceFolder.slice(markerIndex + marker.length);
  if (!branchPart || branchPart.includes(path.sep)) return null;
  return workspaceFolder.slice(0, markerIndex);
}

// A worktree without its own tasks.json inherits its parent repo's. The parent
// is either known to the caller (a project worktree under <project>/repos/,
// whose source repo is recorded in the database) or inferred from the
// `.claude/worktrees/<name>` layout the Claude CLI uses.
export function taskFileForWorkspace(workspaceFolder: string, existsSync: (file: string) => boolean = fs.existsSync, knownParentPath: string | null = null): TaskSource | null {
  const localFile = path.join(workspaceFolder, TASKS_RELATIVE_PATH);
  if (existsSync(localFile)) return { filePath: localFile, inherited: false };

  const parentPath = knownParentPath || worktreeParentPath(workspaceFolder);
  if (!parentPath) return null;
  const parentFile = path.join(parentPath, TASKS_RELATIVE_PATH);
  if (!existsSync(parentFile)) return null;
  return { filePath: parentFile, inherited: true, parentPath };
}

export function loadProjectTasks(workspaceFolder: string, options: LoadProjectTasksOptions = {}): NormalizedTask[] {
  const source = taskFileForWorkspace(workspaceFolder, fs.existsSync, options.parentPath || null);
  if (!source) return [];
  const { filePath } = source;
  const text = fs.readFileSync(filePath, 'utf8');
  return loadTasksFromText(text, {
    ...options,
    workspaceFolder,
    filePath,
    fallbackWorkspaceFolder: source.inherited ? source.parentPath : options.fallbackWorkspaceFolder,
  });
}

export function resolveTaskGraph(tasks: NormalizedTask[], label: string): TaskGraphNode {
  const byLabel = new Map(tasks.map((task) => [task.label, task]));
  const visiting = new Set<string>();

  function visit(taskLabel: string): TaskGraphNode {
    const task = byLabel.get(taskLabel);
    if (!task) throw new Error(`Task "${taskLabel}" was not found`);
    if (!task.supported) throw new Error(task.error);
    if (visiting.has(taskLabel)) {
      throw new Error(`Task dependency cycle detected at "${taskLabel}"`);
    }
    visiting.add(taskLabel);
    const dependencies = task.dependsOn.map(visit);
    visiting.delete(taskLabel);
    return { task, dependencies };
  }

  return visit(label);
}
