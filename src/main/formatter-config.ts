// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What configures the formatter (formatter.ts) and is read without running any code of the project: the globs of
// .prettierignore and of a configuration's overrides, .editorconfig, and a Prettier configuration written as data.

import fs from 'fs';
import path from 'path';
import { fieldsOf, isList } from '../common/unknown-values';
import { present } from '../common/present';

/** Prettier options as plain data. */
export type PrettierOptions = Record<string, unknown>;

/** The project's Prettier configuration as data, or the file of one that is code. */
export type DataConfigResult = { code: string } | { options: PrettierOptions; file: string; dir: string } | null;

interface DataConfigDeps {
  readFile?: (file: string) => string;
  exists?: (file: string) => boolean;
  parseYaml?: (text: string) => unknown;
}

/** Message of anything thrown. */
export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(fieldsOf(err).message);
}

/** What a configuration file holds, as options: a copy of its fields, none when it holds no object. */
function optionsOf(value: unknown): PrettierOptions {
  return typeof value === 'object' ? { ...value } : {};
}

const CODE_CONFIGS = ['prettier.config.js', 'prettier.config.cjs', 'prettier.config.mjs', 'prettier.config.ts', 'prettier.config.cts', 'prettier.config.mts', '.prettierrc.js', '.prettierrc.cjs', '.prettierrc.mjs', '.prettierrc.ts', '.prettierrc.cts', '.prettierrc.mts'];
const DATA_CONFIGS = ['.prettierrc', '.prettierrc.json', '.prettierrc.yaml', '.prettierrc.yml'];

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

/** A text with every sign of a regular expression in it escaped, but for "*", "?" and braces. */
const escaped = (text: string): string => text.replace(/[.+^$()|[\]\\]/g, '\\$&');

/** The expression for a part of a glob, and where what follows it starts. */
interface GlobPiece {
  re: string;
  next: number;
}

/** "*" stays within a folder; "**", with a "/" after it or not, does not. */
function starPiece(glob: string, i: number): GlobPiece {
  if (glob[i + 1] !== '*') return { re: '[^/]*', next: i + 1 };
  return { re: '.*', next: glob[i + 2] === '/' ? i + 3 : i + 2 };
}

/** "{a,b}": one of them; a "{" that nothing closes is itself. */
function bracePiece(glob: string, i: number): GlobPiece {
  const end = glob.indexOf('}', i);
  if (end < 0) return { re: '\\{', next: i + 1 };
  const choices = glob
    .slice(i + 1, end)
    .split(',')
    .map((choice) => escaped(choice).replace(/\*/g, '[^/]*'));
  return { re: `(?:${choices.join('|')})`, next: end + 1 };
}

function globPiece(glob: string, i: number): GlobPiece {
  const c = glob.charAt(i);
  if (c === '*') return starPiece(glob, i);
  if (c === '?') return { re: '[^/]', next: i + 1 };
  return c === '{' ? bracePiece(glob, i) : { re: escaped(c), next: i + 1 };
}

function globRegex(glob: string): string {
  let re = '';
  let i = 0;
  while (i < glob.length) {
    const piece = globPiece(glob, i);
    re += piece.re;
    i = piece.next;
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
    // eslint-disable-next-line security/detect-non-literal-regexp -- made of a line of the project's .prettierignore, its signs escaped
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
    // eslint-disable-next-line security/detect-non-literal-regexp -- made of a glob of the project's own configuration, its signs escaped
    const re = new RegExp(glob.includes('/') ? `^${globRegex(glob)}$` : `(?:^|/)${globRegex(glob)}$`);
    return re.test(rel);
  });
}

// ── Configuration as data ──────────────────────────────────────────

/** What ends a line for a regular expression. */
const LINE_END = /[\n\r\u2028\u2029]/;

/** Whether an .editorconfig is the last one up: "root = true", its words on one line or on lines of their own. */
function isRootConfig(text: string): boolean {
  const written = text
    .split(/[\n\r\u2028\u2029]/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
  return /^root\s*=\s*true$/im.test(written);
}

/** The .editorconfig files that apply to a file, the outermost first. */
function editorconfigsOf(filePath: string, top: string | null | undefined, readFile: (file: string) => string): { dir: string; text: string }[] {
  const found: { dir: string; text: string }[] = [];
  for (const dir of foldersUp(filePath, top)) {
    let text: string;
    try {
      text = readFile(path.join(dir, '.editorconfig'));
    } catch {
      continue;
    }
    found.unshift({ dir, text });
    if (isRootConfig(text)) break;
  }
  return found;
}

/** A line without its comment, which runs from a "#" or a ";" to the end of the line. */
function withoutComment(line: string): string {
  const from = Math.max(line.lastIndexOf('\n'), line.lastIndexOf('\r'), line.lastIndexOf('\u2028'), line.lastIndexOf('\u2029')) + 1;
  const at = line.slice(from).search(/[#;]/);
  return at < 0 ? line : line.slice(0, from + at);
}

/** The key and the value of a "key = value" line (trimmed); null for any other. */
function propertyOf(line: string): [string, string] | null {
  const eq = line.indexOf('=');
  if (eq < 1) return null;
  const value = line.slice(eq + 1).trimStart();
  return LINE_END.test(value) ? null : [line.slice(0, eq).trimEnd(), value];
}

/** Sets in `props` what the sections of one .editorconfig that match `rel` say. */
function readEditorconfig(text: string, rel: string, props: Record<string, string>): void {
  let applies = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = withoutComment(raw).trim();
    if (!line) continue;
    const section = /^\[(.+)]$/.exec(line);
    if (section) {
      const glob = present(section[1], 'section');
      applies = matchesFiles(glob.startsWith('/') ? glob.slice(1) : glob, rel);
      continue;
    }
    const property = propertyOf(line);
    if (property && applies) props[property[0].toLowerCase()] = property[1].toLowerCase();
  }
}

/** The properties of .editorconfig that Prettier reads, as its options. */
function prettierOptionsOf(props: Record<string, string>): PrettierOptions {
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

/** .editorconfig's settings for a file, as Prettier options (those it reads). */
export function editorconfigOptions(filePath: string, top: string | null | undefined, { readFile = (f: string) => fs.readFileSync(f, 'utf8') }: { readFile?: (file: string) => string } = {}): PrettierOptions {
  const props: Record<string, string> = {};
  for (const { dir, text } of editorconfigsOf(filePath, top, readFile)) {
    readEditorconfig(text, path.relative(dir, filePath).split(path.sep).join('/'), props);
  }
  return prettierOptionsOf(props);
}

type ConfigReaders = Required<DataConfigDeps>;

/** A configuration written as data, in the file `name` of `dir`. */
function dataFileConfig(dir: string, name: string, { readFile, parseYaml }: ConfigReaders): DataConfigResult {
  const file = path.join(dir, name);
  const text = readFile(file);
  let options: unknown;
  try {
    options = name.endsWith('.json') ? JSON.parse(text) : parseYaml(text);
  } catch (err) {
    throw new Error(`${file}: ${messageOf(err)}`, { cause: err });
  }
  return { options: optionsOf(options), file, dir };
}

/** The "prettier" key of a package.json; undefined when it has none, or cannot be read. */
function prettierKey(file: string, readFile: (file: string) => string): unknown {
  try {
    const json: unknown = JSON.parse(readFile(file));
    return fieldsOf(json).prettier;
  } catch {
    return undefined;
  }
}

function packageConfig(dir: string, { readFile, exists }: ConfigReaders): DataConfigResult {
  const pkg = path.join(dir, 'package.json');
  if (!exists(pkg)) return null;
  const prettier = prettierKey(pkg, readFile);
  if (prettier === undefined) return null;
  return typeof prettier === 'string' ? { code: `${pkg} ("prettier": "${prettier}")` } : { options: optionsOf(prettier), file: pkg, dir };
}

/** The configuration of one folder: one that is code comes first, then a data file, then package.json's key. */
function folderConfig(dir: string, readers: ConfigReaders): DataConfigResult {
  const code = CODE_CONFIGS.find((name) => readers.exists(path.join(dir, name)));
  if (code) return { code: path.join(dir, code) };
  const data = DATA_CONFIGS.find((name) => readers.exists(path.join(dir, name)));
  return data ? dataFileConfig(dir, data, readers) : packageConfig(dir, readers);
}

// nosemgrep: ajinabraham.njsscan.eval.eval_yaml_deserialize.yaml_deserialize -- js-yaml 5's load reads with its core schema: plain data only, no type that runs code
const loadYaml = (text: string): unknown => (require('js-yaml') as typeof import('js-yaml')).load(text); // eslint-disable-line @typescript-eslint/no-require-imports -- lazy, as it was: YAML is loaded only for a configuration written in it

/**
 * The project's Prettier configuration when it is data:
 * { options, file } (null when there is none) or { code: file } when it is code.
 */
export function dataConfig(filePath: string, top: string | null | undefined, { readFile = (f: string) => fs.readFileSync(f, 'utf8'), exists = fs.existsSync, parseYaml = loadYaml }: DataConfigDeps = {}): DataConfigResult {
  for (const dir of foldersUp(filePath, top)) {
    const config = folderConfig(dir, { readFile, exists, parseYaml });
    if (config) return config;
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
