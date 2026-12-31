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
import { fieldsOf } from '../common/unknown-values';
import { present } from '../common/present';
import { dataConfig, editorconfigOptions, ignoreMatcher, messageOf, resolveOptions, type DataConfigResult, type PrettierOptions } from './formatter-config';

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

function isPrettier(value: unknown): value is Prettier {
  const { format, getFileInfo, resolveConfig } = fieldsOf(value);
  return typeof format === 'function' && typeof getFileInfo === 'function' && typeof resolveConfig === 'function';
}

/** The Prettier module at `resolved`: what it exports by default, when that one formats, or itself. */
async function importPrettier(resolved: string): Promise<Prettier> {
  // eslint-disable-next-line no-unsanitized/method -- the Prettier of the file's own project, which is run on purpose (see the top)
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

export function appParserFor(filePath: string): AppParser | null {
  const ext = path.extname(filePath).toLowerCase();
  return APP_PARSERS.find((p) => p.exts.includes(ext)) || null;
}

function within(folder: string, file: string): boolean {
  const rel = path.relative(folder, file);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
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
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy, as it was: the app's Prettier is loaded the first time it formats
    if (!app) app = appPrettier || { standalone: require('prettier/standalone') as AppPrettier['standalone'], plugins: {} };
    const loaded: AppPrettier = app;
    const plugins = names.map((name) => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports, security/detect-non-literal-require -- lazy, each plugin the first time; `name` is one of APP_PARSERS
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
