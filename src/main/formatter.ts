// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// formatter.js — Format Document and Format Selection for the editor, in the
// main process (JSON is formatted in the editor itself, with jsonc-parser).
//
// 1. The project's own Prettier (node_modules/prettier in the file's project
//    folder), with its configuration, its .prettierignore and .editorconfig:
//    what the project's own `prettier --write` would do. It is the project's
//    code, run only for files inside a project's folders.
// 2. Otherwise the app's Prettier (prettier/standalone and the plugins of the
//    languages it formats, loaded the first time), which runs no project
//    code: it reads only configuration files that are data (.prettierrc as
//    JSON or YAML, the "prettier" key of package.json, .editorconfig) and,
//    without one, follows the file's own indentation and line breaks. A
//    configuration that is code (prettier.config.js …) is not run: the file
//    is left as it is and the message says to install the project's
//    dependencies.
// 3. A language Prettier does not know: { unsupported }, and the editor asks
//    the file's language server instead.

import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { pathToFileURL } from 'url';
import { narrowed } from '../common/narrow';
import { fieldsOf, isList } from '../common/unknown-values';
import { present } from '../common/present';

/** Prettier options as plain data. */
type PrettierOptions = Record<string, unknown>;

interface PrettierPlugin {
  [key: string]: unknown;
}

/** The part of a Prettier module the formatter calls. */
interface Prettier {
  format(text: string, options: PrettierOptions): Promise<string>;
  getFileInfo(filePath: string, options: { ignorePath?: string | undefined }): Promise<{ ignored: boolean; inferredParser: string | null }>;
  resolveConfig(filePath: string, options: { editorconfig: boolean }): Promise<PrettierOptions | null>;
}

/** The app's Prettier: prettier/standalone and the plugins loaded so far. */
interface AppPrettier {
  standalone: { format: (text: string, options: PrettierOptions) => Promise<string> };
  plugins: Record<string, PrettierPlugin>;
}

interface AppParser {
  exts: string[];
  parser: string;
  plugins: string[];
}

interface FormatterLog {
  warn?: (message: string) => void;
}

interface FormatterOptions {
  folderOf: (filePath: string) => { folder: string } | null | undefined;
  log?: FormatterLog;
  appPrettier?: AppPrettier | null;
}

interface FormatRequest {
  filePath: string;
  text: string;
  range?: { from: number; to: number } | null;
  indentation?: { insertSpaces: boolean; size: number };
  eol?: string;
}

type FormatResult = { formatted: string; by: 'project' | 'app' } | { ignored: true; message: string } | { unsupported: true } | { error: string; message: string };

/** The project's Prettier configuration as data, or the file of one that is code. */
type DataConfigResult = { code: string } | { options: PrettierOptions; file: string; dir: string } | null;

interface DataConfigDeps {
  readFile?: (file: string) => string;
  exists?: (file: string) => boolean;
  parseYaml?: (text: string) => unknown;
}

/** Message of anything thrown. */
function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(fieldsOf(err).message);
}

/** What a configuration file holds, as options: a copy of its fields, none when it holds no object. */
function optionsOf(value: unknown): PrettierOptions {
  return typeof value === 'object' ? { ...value } : {};
}

function isPrettier(value: unknown): value is Prettier {
  const { format, getFileInfo, resolveConfig } = fieldsOf(value);
  return typeof format === 'function' && typeof getFileInfo === 'function' && typeof resolveConfig === 'function';
}

/** The Prettier module at `resolved`: what it exports by default, when that one formats, or itself. */
async function importPrettier(resolved: string): Promise<Prettier> {
  const mod: unknown = await import(pathToFileURL(resolved).href);
  const inner = fieldsOf(mod).default;
  return narrowed(fieldsOf(inner).format ? inner : mod, isPrettier, 'a Prettier module');
}

// The app's Prettier: the parser for each file and the plugins it needs.
const APP_PARSERS: AppParser[] = [
  { exts: ['.js', '.mjs', '.cjs', '.jsx'], parser: 'babel', plugins: ['babel', 'estree'] },
  { exts: ['.ts', '.mts', '.cts', '.tsx'], parser: 'typescript', plugins: ['typescript', 'estree'] },
  { exts: ['.json', '.jsonc', '.json5'], parser: 'json', plugins: ['babel', 'estree'] },
  { exts: ['.css'], parser: 'css', plugins: ['postcss'] },
  { exts: ['.scss'], parser: 'scss', plugins: ['postcss'] },
  { exts: ['.less'], parser: 'less', plugins: ['postcss'] },
  { exts: ['.md', '.markdown'], parser: 'markdown', plugins: ['markdown'] },
  { exts: ['.mdx'], parser: 'mdx', plugins: ['markdown'] },
  { exts: ['.yml', '.yaml'], parser: 'yaml', plugins: ['yaml'] },
  { exts: ['.html', '.htm'], parser: 'html', plugins: ['html', 'postcss', 'babel', 'estree'] },
  { exts: ['.vue'], parser: 'vue', plugins: ['html', 'postcss', 'babel', 'estree', 'typescript'] },
  { exts: ['.graphql', '.gql'], parser: 'graphql', plugins: ['graphql'] },
];

const CODE_CONFIGS = ['prettier.config.js', 'prettier.config.cjs', 'prettier.config.mjs', 'prettier.config.ts', 'prettier.config.cts', 'prettier.config.mts', '.prettierrc.js', '.prettierrc.cjs', '.prettierrc.mjs', '.prettierrc.ts', '.prettierrc.cts', '.prettierrc.mts'];
const DATA_CONFIGS = ['.prettierrc', '.prettierrc.json', '.prettierrc.yaml', '.prettierrc.yml'];

export function appParserFor(filePath: string): AppParser | null {
  const ext = path.extname(filePath).toLowerCase();
  return APP_PARSERS.find((p) => p.exts.includes(ext)) || null;
}

function within(folder: string, file: string): boolean {
  const rel = path.relative(folder, file);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** The folders from the file's own up to `top` (included), or up to five levels without one. */
function foldersUp(filePath: string, top: string | null | undefined): string[] {
  const out: string[] = [];
  let dir = path.dirname(filePath);
  for (let i = 0; i < 64; i++) {
    out.push(dir);
    if ((top && dir === top) || (!top && out.length >= 5)) break;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return out;
}

// ── Globs: .prettierignore lines and overrides' files ───────────────

function globRegex(glob: string): string {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob.charAt(i);
    if (c === '*' && glob[i + 1] === '*') {
      re += '.*';
      i++;
      if (glob[i + 1] === '/') i++;
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else if (c === '{') {
      const end = glob.indexOf('}', i);
      if (end < 0) {
        re += '\\{';
        continue;
      }
      re += `(?:${glob
        .slice(i + 1, end)
        .split(',')
        .map((s) => s.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*'))
        .join('|')})`;
      i = end;
    } else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return re;
}

/** A gitignore-style matcher of `lines` (relative paths with /): (rel) → ignored. */
export function ignoreMatcher(lines: string[]): (rel: string) => boolean {
  const rules: { negate: boolean; re: RegExp; dirOnly: boolean }[] = [];
  for (const raw of lines) {
    let line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const negate = line.startsWith('!');
    if (negate) line = line.slice(1);
    const dirOnly = line.endsWith('/');
    if (dirOnly) line = line.slice(0, -1);
    const anchored = line.includes('/');
    if (line.startsWith('/')) line = line.slice(1);
    const body = globRegex(line);
    const re = new RegExp(anchored ? `^${body}(?:/.*)?$` : `(?:^|/)${body}(?:/.*)?$`);
    rules.push({ negate, re, dirOnly });
  }
  return (rel) => {
    let ignored = false;
    for (const rule of rules) if (rule.re.test(rel)) ignored = !rule.negate;
    return ignored;
  };
}

/** A glob of an overrides entry against a path relative to the configuration's folder. */
export function matchesFiles(files: unknown, rel: string): boolean {
  return [files].flat().some((glob) => {
    if (typeof glob !== 'string') return false;
    const re = new RegExp(glob.includes('/') ? `^${globRegex(glob)}$` : `(?:^|/)${globRegex(glob)}$`);
    return re.test(rel);
  });
}

// ── Configuration as data ──────────────────────────────────────────

/** .editorconfig's settings for a file, as Prettier options (those it reads). */
export function editorconfigOptions(filePath: string, top: string | null | undefined, { readFile = (f: string) => fs.readFileSync(f, 'utf8') }: { readFile?: (file: string) => string } = {}): PrettierOptions {
  const found: { dir: string; text: string }[] = [];
  for (const dir of foldersUp(filePath, top)) {
    let text: string;
    try {
      text = readFile(path.join(dir, '.editorconfig'));
    } catch {
      continue;
    }
    found.unshift({ dir, text });
    if (/^\s*root\s*=\s*true\s*$/im.test(text)) break;
  }
  const props: Record<string, string> = {};
  for (const { dir, text } of found) {
    const rel = path.relative(dir, filePath).split(path.sep).join('/');
    let applies = false;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.replace(/[#;].*$/, '').trim();
      if (!line) continue;
      const section = /^\[(.+)]$/.exec(line);
      if (section) {
        const glob = present(section[1], 'section');
        applies = matchesFiles(glob.startsWith('/') ? glob.slice(1) : glob, rel);
        continue;
      }
      const kv = /^([^=]+?)\s*=\s*(.*)$/.exec(line);
      if (kv && applies) props[present(kv[1], 'key').toLowerCase()] = present(kv[2], 'value').toLowerCase();
    }
  }
  const options: PrettierOptions = {};
  if (props.indent_style === 'tab') options.useTabs = true;
  if (props.indent_style === 'space') options.useTabs = false;
  const width = Number(props.indent_size === 'tab' ? props.tab_width : props.indent_size || props.tab_width);
  if (Number.isInteger(width) && width > 0) options.tabWidth = width;
  const max = Number(props.max_line_length);
  if (Number.isInteger(max) && max > 0) options.printWidth = max;
  const endOfLine = ['lf', 'crlf', 'cr'].find((name) => name === props.end_of_line);
  if (endOfLine) options.endOfLine = endOfLine;
  return options;
}

/**
 * The project's Prettier configuration when it is data:
 * { options, file } (null when there is none) or { code: file } when it is code.
 */
// nosemgrep: ajinabraham.njsscan.eval.eval_yaml_deserialize.yaml_deserialize -- js-yaml 5's load reads with its core schema: plain data only, no type that runs code
export function dataConfig(filePath: string, top: string | null | undefined, { readFile = (f: string) => fs.readFileSync(f, 'utf8'), exists = fs.existsSync, parseYaml = (text: string) => (require('js-yaml') as typeof import('js-yaml')).load(text) }: DataConfigDeps = {}): DataConfigResult {
  for (const dir of foldersUp(filePath, top)) {
    for (const name of CODE_CONFIGS) if (exists(path.join(dir, name))) return { code: path.join(dir, name) };
    for (const name of DATA_CONFIGS) {
      const file = path.join(dir, name);
      if (!exists(file)) continue;
      const text = readFile(file);
      let options: unknown;
      try {
        options = name.endsWith('.json') ? JSON.parse(text) : parseYaml(text);
      } catch (err) {
        throw new Error(`${file}: ${messageOf(err)}`);
      }
      return { options: optionsOf(options), file, dir };
    }
    const pkg = path.join(dir, 'package.json');
    if (exists(pkg)) {
      let json: { prettier?: unknown } | null = null;
      try {
        json = JSON.parse(readFile(pkg));
      } catch {}
      if (json && json.prettier !== undefined) {
        if (typeof json.prettier === 'string') return { code: `${pkg} ("prettier": "${json.prettier}")` };
        return { options: optionsOf(json.prettier), file: pkg, dir };
      }
    }
  }
  return null;
}

/** A configuration's options for a file: its own, with the overrides that match the file. */
export function resolveOptions(config: { options: PrettierOptions; dir: string }, filePath: string): PrettierOptions {
  const { overrides, ...base } = config.options;
  const rel = path.relative(config.dir, filePath).split(path.sep).join('/');
  const out = { ...base };
  for (const entry of isList(overrides) ? overrides : []) {
    const { files, excludeFiles, options } = fieldsOf(entry);
    if (matchesFiles(files, rel) && !(excludeFiles && matchesFiles(excludeFiles, rel))) Object.assign(out, options || {});
  }
  delete out.plugins;
  delete out.$schema;
  return out;
}

// ── The formatter ───────────────────────────────────────────────────

type Indentation = NonNullable<FormatRequest['indentation']>;

/** The project's Prettier for a file in `folder`, or null; each module is loaded once. */
function projectPrettierLoader(): (filePath: string, folder: string) => Promise<Prettier | null> {
  const projectPrettiers = new Map<string, Prettier>(); // resolved path → module
  return async (filePath, folder) => {
    let resolved: string;
    try {
      resolved = createRequire(path.join(path.dirname(filePath), 'noop.js')).resolve('prettier');
    } catch {
      return null;
    }
    if (!within(folder, resolved)) return null;
    const known = projectPrettiers.get(resolved);
    if (known) return known;
    const prettier = await importPrettier(resolved);
    projectPrettiers.set(resolved, prettier);
    return prettier;
  };
}

/** The app's Prettier with the plugins of `names`, each loaded the first time. */
function appModulesLoader(appPrettier: AppPrettier | null) {
  let app: AppPrettier | null = null;
  return (names: string[]) => {
    if (!app) app = appPrettier || { standalone: require('prettier/standalone') as AppPrettier['standalone'], plugins: {} };
    const loaded: AppPrettier = app;
    const plugins = names.map((name) => {
      if (!loaded.plugins[name]) loaded.plugins[name] = require(`prettier/plugins/${name}`) as PrettierPlugin;
      return loaded.plugins[name];
    });
    return { format: loaded.standalone.format, plugins };
  };
}

async function formatByProject(prettier: Prettier, folder: string, { filePath, text }: FormatRequest, rangeOptions: PrettierOptions): Promise<FormatResult> {
  const ignorePath = path.join(folder, '.prettierignore');
  const info = await prettier.getFileInfo(filePath, { ignorePath: fs.existsSync(ignorePath) ? ignorePath : undefined });
  if (info.ignored) return { ignored: true, message: 'Ignored by .prettierignore' };
  if (!info.inferredParser) return { unsupported: true };
  const options = (await prettier.resolveConfig(filePath, { editorconfig: true })) || {};
  const formatted = await prettier.format(text, { ...options, filepath: filePath, ...rangeOptions });
  return { formatted, by: 'project' };
}

/** Whether the .prettierignore of `dir` names the file; no, when there is none to read. */
function ignoredIn(dir: string, filePath: string): boolean {
  try {
    const lines = fs.readFileSync(path.join(dir, '.prettierignore'), 'utf8').split(/\r?\n/);
    const rel = path.relative(dir, filePath).split(path.sep).join('/');
    return ignoreMatcher(lines)(rel);
  } catch {
    return false;
  }
}

/** The app's Prettier options of a file: the editor's own only where nothing configures them. */
function appOptions(config: Extract<DataConfigResult, { dir: string }> | null, filePath: string, top: string | null, editor: { indentation: Indentation; eol: string }): PrettierOptions {
  const fromEditorconfig = editorconfigOptions(filePath, top);
  const fromEditor: PrettierOptions =
    config || Object.keys(fromEditorconfig).length
      ? {}
      : {
          useTabs: !editor.indentation.insertSpaces,
          tabWidth: editor.indentation.size,
          endOfLine: editor.eol === '\r\n' ? 'crlf' : 'lf',
        };
  return { ...fromEditor, ...fromEditorconfig, ...(config ? resolveOptions(config, filePath) : {}) };
}

async function formatByApp(appModules: ReturnType<typeof appModulesLoader>, { filePath, text, indentation = { insertSpaces: true, size: 2 }, eol = '\n' }: FormatRequest, folder: string | null, rangeOptions: PrettierOptions): Promise<FormatResult> {
  const parser = appParserFor(filePath);
  if (!parser) return { unsupported: true };
  const top = folder || null;
  const config = dataConfig(filePath, top);
  if (config && 'code' in config) {
    return { error: 'code-config', message: `The project's Prettier configuration is code (${path.basename(config.code)}): install the project's dependencies to use its own Prettier` };
  }
  if (ignoredIn(top || path.dirname(filePath), filePath)) return { ignored: true, message: 'Ignored by .prettierignore' };
  const options = appOptions(config, filePath, top, { indentation, eol });
  const { format: run, plugins } = appModules(parser.plugins);
  const formatted = await run(text, { ...options, parser: parser.parser, plugins, ...rangeOptions });
  return { formatted, by: 'app' };
}

export function createFormatter({ folderOf, log = console, appPrettier = null }: FormatterOptions) {
  const projectPrettier = projectPrettierLoader();
  const appModules = appModulesLoader(appPrettier);

  /**
   * Format `text` of `filePath` ({ from, to } for a selection). `indentation`
   * ({ insertSpaces, size }) and `eol` are the editor's, used when nothing
   * configures them. Returns { formatted, by: 'project' | 'app' },
   * { ignored }, { unsupported } or { error }.
   */
  async function format(request: FormatRequest): Promise<FormatResult> {
    const { filePath, range = null } = request;
    const place = folderOf(filePath);
    const folder = place ? place.folder : null;
    const rangeOptions: PrettierOptions = range ? { rangeStart: range.from, rangeEnd: range.to } : {};

    if (folder) {
      const prettier = await projectPrettier(filePath, folder);
      if (prettier) return formatByProject(prettier, folder, request, rangeOptions);
    }
    return formatByApp(appModules, request, folder, rangeOptions);
  }

  return {
    async format(request: FormatRequest): Promise<FormatResult> {
      try {
        return await format(request);
      } catch (err) {
        log.warn?.(`[format] ${request.filePath}: ${messageOf(err)}`);
        return { error: 'failed', message: present(String(fieldsOf(err).message || err).split('\n')[0], 'first line') };
      }
    },
  };
}
