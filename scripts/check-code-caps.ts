#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * Code caps, measured on the syntax tree (the TypeScript compiler API). A port of check_code_caps.py, with the same
 * caps. There is no list of exceptions: a file that goes over a cap fails.
 *
 * Caps (a value ABOVE the cap is a violation):
 *
 *   file      500 lines
 *   function   50 lines (decorators included): declarations, methods, accessors, arrow functions, function expressions
 *   class     300 lines (decorators included)
 *   params      4 per function (a `this` parameter is not counted)
 *   nesting     4 levels of if/for/while/do/switch/try inside one function (an `else if` stays on its `if`'s level;
 *               a nested function is measured on its own)
 *
 * Test code (test/, testing/, e2e/, *.test.*) counts towards the file cap only: its functions are describe and test
 * callbacks, as long as their cases.
 *
 *   node scripts/check-code-caps.ts                    the whole repository (npm run check, CI)
 *   node scripts/check-code-caps.ts --files FILE...    these files only: what a git hook is about to take
 *
 * Exit 0: nothing over a cap. 1: something is. 2: an argument is wrong, or a file could not be read.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { byCodePoint } from './gates/ratchet.ts';

type Kind = 'file' | 'function' | 'class' | 'params' | 'nesting';

const CAPS: Readonly<Record<Kind, number>> = { file: 500, function: 50, class: 300, params: 4, nesting: 4 };
const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const EXCLUDED_DIRS = new Set(['.git', '.claude', '.idea', '.qodana', '.stryker-tmp', 'build', 'coverage', 'dist', 'node_modules', 'out', 'playwright-report', 'reports', 'test-results']);
// Generated, vendored or frozen code: nobody writes it by hand. And companion/, an app of its own that the caps do not hold yet.
const EXCLUDED_PREFIXES = ['companion/', 'testing/classic/', 'test/fixtures/', 'templates/', 'src/renderer/legacy/'];
const GENERATED = /\.generated\./;
const TEST_CODE = [/^test\//, /^server\/test\//, /^testing\//, /^e2e\//, /\.test\.[cm]?[jt]sx?$/];

interface Measure {
  readonly path: string;
  readonly line: number;
  readonly kind: Kind;
  readonly name: string;
  readonly value: number;
}

interface Walk {
  readonly path: string;
  readonly source: ts.SourceFile;
  readonly found: Measure[];
}

interface Frame {
  depth: number;
  max: number;
}

const keyOf = (item: Measure): string => `${item.path}::${item.kind}::${item.name}`;

function describe(item: Measure): string {
  const what = item.kind === 'file' ? 'file' : `${item.kind} '${item.name}'`;
  const unit = item.kind === 'file' || item.kind === 'function' || item.kind === 'class' ? ' lines' : '';
  return `${item.path}:${String(item.line)}: ${what} = ${String(item.value)}${unit} (cap ${String(CAPS[item.kind])})`;
}

// --------------------------------------------------------------------------- syntax tree measures

const lineOf = (source: ts.SourceFile, position: number): number => source.getLineAndCharacterOfPosition(position).line + 1;

/** First line (decorators included) and number of lines of a function or class. */
function span(node: ts.Node, source: ts.SourceFile): readonly [number, number] {
  const start = lineOf(source, node.getStart(source));
  return [start, lineOf(source, node.getEnd()) - start + 1];
}

/** Lines as Python's str.splitlines() counts them: a final line break does not open another line. */
function countLines(text: string): number {
  if (text === '') return 0;
  const lines = text.split(/\r\n|\r|\n/);
  return text.endsWith('\n') || text.endsWith('\r') ? lines.length - 1 : lines.length;
}

const hasBody = (node: ts.Node): node is ts.FunctionLikeDeclaration => ts.isFunctionLike(node) && 'body' in node && node.body !== undefined;

/** Statements that open a level of nesting. An `else if` stays on its `if`'s level, as Python's `elif`. */
function opensLevel(node: ts.Node): boolean {
  if (ts.isIfStatement(node)) return !(ts.isIfStatement(node.parent) && node.parent.elseStatement === node);
  return ts.isIterationStatement(node, false) || ts.isSwitchStatement(node) || ts.isTryStatement(node);
}

/** A getter and a setter share their name: `get x` and `set x` keep their keys apart. */
function ownLabel(node: ts.Node, own: ts.DeclarationName, source: ts.SourceFile): string {
  if (ts.isGetAccessor(node)) return `get ${own.getText(source)}`;
  if (ts.isSetAccessor(node)) return `set ${own.getText(source)}`;
  return own.getText(source);
}

/** The name a function or class is known by: its own, the one it is assigned to, or the call it is handed to. */
function labelOf(node: ts.FunctionLikeDeclaration | ts.ClassLikeDeclaration, source: ts.SourceFile): string {
  if (ts.isConstructorDeclaration(node)) return 'constructor';
  const own = ts.getNameOfDeclaration(node);
  if (own) return ownLabel(node, own, source);
  return parentLabel(node.parent, source);
}

function parentLabel(parent: ts.Node, source: ts.SourceFile): string {
  if (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) {
    return parent.name.getText(source);
  }
  if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) {
    return `${parent.expression.getText(source).replace(/\s+/g, '').slice(0, 60)}()`;
  }
  return '<anonymous>';
}

function countParams(node: ts.FunctionLikeDeclaration): number {
  return node.parameters.filter((parameter) => !(ts.isIdentifier(parameter.name) && parameter.name.text === 'this')).length;
}

function record(walk: Walk, at: readonly [number, Kind], name: string, value: number): void {
  const [line, kind] = at;
  if (value > CAPS[kind]) walk.found.push({ path: walk.path, line, kind, name, value });
}

function visitFunction(node: ts.FunctionLikeDeclaration, scope: readonly string[], walk: Walk): void {
  const [start, length] = span(node, walk.source);
  const label = labelOf(node, walk.source);
  const name = [...scope, label].join('.');
  const frame: Frame = { depth: 0, max: 0 };
  record(walk, [start, 'function'], name, length);
  record(walk, [start, 'params'], name, countParams(node));
  ts.forEachChild(node, (child) => {
    visit(child, [...scope, label], frame, walk);
  });
  record(walk, [start, 'nesting'], name, frame.max);
}

function visitClass(node: ts.ClassLikeDeclaration, scope: readonly string[], walk: Walk): void {
  const [start, length] = span(node, walk.source);
  const label = labelOf(node, walk.source);
  record(walk, [start, 'class'], [...scope, label].join('.'), length);
  ts.forEachChild(node, (child) => {
    visit(child, [...scope, label], { depth: 0, max: 0 }, walk);
  });
}

/** Any other node: its children belong to the same function, one level deeper if it opens one. */
function visitInner(node: ts.Node, scope: readonly string[], frame: Frame, walk: Walk): void {
  const opens = opensLevel(node);
  if (opens) {
    frame.depth += 1;
    frame.max = Math.max(frame.max, frame.depth);
  }
  ts.forEachChild(node, (child) => {
    visit(child, scope, frame, walk);
  });
  if (opens) frame.depth -= 1;
}

function visit(node: ts.Node, scope: readonly string[], frame: Frame, walk: Walk): void {
  if (hasBody(node)) visitFunction(node, scope, walk);
  else if (ts.isClassLike(node)) visitClass(node, scope, walk);
  else visitInner(node, scope, frame, walk);
}

/** Make keys unique when a name repeats (overloads, conditional definitions, many callbacks): `name#2`. */
function dedupeNames(found: readonly Measure[]): Measure[] {
  const seen = new Map<string, number>();
  return found.map((item) => {
    const count = (seen.get(keyOf(item)) ?? 0) + 1;
    seen.set(keyOf(item), count);
    return count === 1 ? item : { ...item, name: `${item.name}#${String(count)}` };
  });
}

const isTestCode = (relPath: string): boolean => TEST_CODE.some((pattern) => pattern.test(relPath));

function scriptKind(relPath: string): ts.ScriptKind {
  if (relPath.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (relPath.endsWith('.jsx')) return ts.ScriptKind.JSX;
  return /\.[cm]?js$/.test(relPath) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
}

/** All violations in one file's source text. */
function measureSource(text: string, relPath: string): Measure[] {
  const found: Measure[] = [];
  const lines = countLines(text);
  if (lines > CAPS.file) found.push({ path: relPath, line: 1, kind: 'file', name: '-', value: lines });
  if (isTestCode(relPath)) return found;
  const source = ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true, scriptKind(relPath));
  const walk: Walk = { path: relPath, source, found };
  ts.forEachChild(source, (child) => {
    visit(child, [], { depth: 0, max: 0 }, walk);
  });
  return dedupeNames(found);
}

// --------------------------------------------------------------------------- repository walk

/** Tracked and untracked-but-not-ignored files, or undefined outside a git repository. */
function gitFiles(root: string): string[] | undefined {
  try {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, as every hook of this repository
    const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.toString('utf8').split('\0').filter(Boolean);
  } catch {
    return undefined;
  }
}

const walkFiles = (root: string): string[] => readdirSync(root, { recursive: true, encoding: 'utf8' }).map((name) => name.split('\\').join('/'));

function kept(root: string, relPath: string): boolean {
  if (!SOURCE.test(relPath) || GENERATED.test(relPath)) return false;
  if (EXCLUDED_PREFIXES.some((prefix) => relPath.startsWith(prefix))) return false;
  if (
    relPath
      .split('/')
      .slice(0, -1)
      .some((part) => EXCLUDED_DIRS.has(part))
  )
    return false;
  const full = join(root, relPath);
  return existsSync(full) && statSync(full).isFile();
}

/**
 * What these files are over, each file measured once (git lists a file in conflict once per stage), in a stable
 * order. A file that is not there, or that is in an excluded folder, is left out.
 */
function measureFiles(root: string, files: readonly string[]): Measure[] {
  const measured = [...new Set(files)].filter((relPath) => kept(root, relPath)).sort(byCodePoint);
  return measured.flatMap((relPath) => measureSource(readFileSync(join(root, relPath), 'utf8'), relPath));
}

function measureRepo(root: string): Measure[] {
  return measureFiles(root, gitFiles(root) ?? walkFiles(root));
}

// --------------------------------------------------------------------------- command line

interface Io {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

const STDIO: Io = {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
};

interface Options {
  readonly root: string;
  /** The files to measure, from the root; undefined measures the whole repository. */
  readonly files: readonly string[] | undefined;
}

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

type Parsed = { readonly options: Options; readonly error?: never } | { readonly options?: never; readonly error: string };

/** The options of `argv`, or the message of the first argument that is not one. All that follows --files is files. */
function parseArgs(argv: readonly string[]): Parsed {
  let root = DEFAULT_ROOT;
  const rest = [...argv];
  for (let arg = rest.shift(); arg !== undefined; arg = rest.shift()) {
    if (arg === '--files') return { options: { root, files: rest } };
    if (arg !== '--root') return { error: `unknown argument: ${arg}` };
    const value = rest.shift();
    if (value === undefined) return { error: '--root needs a folder' };
    root = resolve(value);
  }
  return { options: { root, files: undefined } };
}

function report(found: readonly Measure[], io: Io): number {
  if (found.length === 0) {
    io.out('code caps ok');
    return 0;
  }
  for (const item of found) io.err(describe(item));
  io.err(`code caps FAILED: ${String(found.length)} over a cap (see above). There is no list of exceptions: make it fit.`);
  return 1;
}

function main(argv: readonly string[], io: Io = STDIO): number {
  const { options, error } = parseArgs(argv);
  if (options === undefined) {
    io.err(`code caps: ${error}`);
    return 2;
  }
  try {
    const { root, files } = options;
    return report(files === undefined ? measureRepo(root) : measureFiles(root, files), io);
  } catch (error) {
    io.err(`code caps: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
}

export { CAPS, countLines, main, measureFiles, measureRepo, measureSource };
export type { Measure };

const entry = process.argv.at(1);
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  process.exitCode = main(process.argv.slice(2));
}
