#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * Code caps, measured on the syntax tree (the TypeScript compiler API), ratcheted against a baseline. A port of
 * check_code_caps.py, with the same caps, keys and baseline file.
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
 * Ratchet: violations already listed in .code-caps-baseline.json are tolerated as long as they do not GROW. A new
 * violation, or a grown one, fails the check (exit 1).
 *
 *   node scripts/check-code-caps.ts                    check the whole repository
 *   node scripts/check-code-caps.ts --init [--force]   write the baseline from today's violations
 *   node scripts/check-code-caps.ts --update-baseline  ratchet DOWN; never adds a violation
 *
 * Exit 0: no new or grown violation. 1: some. 2: the baseline is unreadable or an argument is wrong.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { byCodePoint } from './gates/ratchet.ts';

type Kind = 'file' | 'function' | 'class' | 'params' | 'nesting';

const CAPS: Readonly<Record<Kind, number>> = { file: 500, function: 50, class: 300, params: 4, nesting: 4 };
const BASELINE_NAME = '.code-caps-baseline.json';
const BASELINE_VERSION = 1;
const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const EXCLUDED_DIRS = new Set([
  '.git',
  '.claude',
  '.idea',
  '.qodana',
  '.stryker-tmp',
  'build',
  'coverage',
  'dist',
  'node_modules',
  'out',
  'playwright-report',
  'reports',
  'test-results',
]);
// Generated, vendored or frozen code: nobody writes it by hand. And companion/, an app of its own that the caps do not hold yet.
const EXCLUDED_PREFIXES = ['companion/', 'testing/classic/', 'test/fixtures/', 'templates/', 'src/renderer/legacy/'];
const GENERATED = /\.generated\./;
const TEST_CODE = [/^test\//, /^testing\//, /^e2e\//, /\.test\.[cm]?[jt]sx?$/];

interface Measure {
  readonly path: string;
  readonly line: number;
  readonly kind: Kind;
  readonly name: string;
  readonly value: number;
}

interface Verdict {
  readonly added: readonly Measure[];
  readonly grown: readonly (readonly [Measure, number])[];
  readonly improved: readonly (readonly [string, number, number])[];
  readonly fixed: readonly string[];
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

const failed = (verdict: Verdict): boolean => verdict.added.length > 0 || verdict.grown.length > 0;

// --------------------------------------------------------------------------- syntax tree measures

const lineOf = (source: ts.SourceFile, position: number): number =>
  source.getLineAndCharacterOfPosition(position).line + 1;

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

const hasBody = (node: ts.Node): node is ts.FunctionLikeDeclaration =>
  ts.isFunctionLike(node) && 'body' in node && node.body !== undefined;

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
  return node.parameters.filter((parameter) => !(ts.isIdentifier(parameter.name) && parameter.name.text === 'this'))
    .length;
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

const walkFiles = (root: string): string[] =>
  readdirSync(root, { recursive: true, encoding: 'utf8' }).map((name) => name.split('\\').join('/'));

function kept(root: string, relPath: string): boolean {
  if (!SOURCE.test(relPath) || GENERATED.test(relPath)) return false;
  if (EXCLUDED_PREFIXES.some((prefix) => relPath.startsWith(prefix))) return false;
  if (relPath.split('/').slice(0, -1).some((part) => EXCLUDED_DIRS.has(part))) return false;
  const full = join(root, relPath);
  return existsSync(full) && statSync(full).isFile();
}

/**
 * Every source file of the repository outside the excluded folders, once each (git lists a file in conflict once
 * per stage), in a stable order.
 */
function sourceFiles(root: string): string[] {
  return [...new Set(gitFiles(root) ?? walkFiles(root))].filter((relPath) => kept(root, relPath)).sort(byCodePoint);
}

function measureRepo(root: string): Measure[] {
  return sourceFiles(root).flatMap((relPath) => measureSource(readFileSync(join(root, relPath), 'utf8'), relPath));
}

// --------------------------------------------------------------------------- baseline ratchet

function isViolations(value: unknown): value is Record<string, number> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((count: unknown) => Number.isInteger(count));
}

/** `{key: value}` from the baseline file; `{}` if it is missing. Throws if it is not a baseline. */
function loadBaseline(path: string): Record<string, number> {
  if (!existsSync(path)) return {};
  const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
  const violations = typeof data === 'object' && data !== null ? (data as { violations?: unknown }).violations : undefined;
  if (!isViolations(violations)) throw new Error(`${BASELINE_NAME} is not a valid code-caps baseline`);
  return { ...violations };
}

function writeBaseline(path: string, violations: Readonly<Record<string, number>>): void {
  const sorted = Object.fromEntries(Object.entries(violations).sort(([a], [b]) => byCodePoint(a, b)));
  const payload = { version: BASELINE_VERSION, caps: CAPS, violations: sorted };
  writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

/** Classify the current violations against the baseline. */
function compare(current: readonly Measure[], baseline: Readonly<Record<string, number>>): Verdict {
  const added: Measure[] = [];
  const grown: (readonly [Measure, number])[] = [];
  const improved: (readonly [string, number, number])[] = [];
  const seen = new Set<string>();
  const tolerated = new Map(Object.entries(baseline));
  for (const item of current) {
    const key = keyOf(item);
    seen.add(key);
    const allowed = tolerated.get(key);
    if (allowed === undefined) added.push(item);
    else if (item.value > allowed) grown.push([item, allowed]);
    else if (item.value < allowed) improved.push([key, allowed, item.value]);
  }
  const fixed = Object.keys(baseline)
    .filter((key) => !seen.has(key))
    .sort(byCodePoint);
  return { added, grown, improved, fixed };
}

/** The baseline lowered to the current values; fixed entries dropped; nothing is ever added. */
function ratcheted(current: readonly Measure[], baseline: Readonly<Record<string, number>>): Record<string, number> {
  const now = new Map(current.map((item) => [keyOf(item), item.value]));
  return Object.fromEntries(
    Object.entries(baseline).flatMap(([key, old]) => {
      const value = now.get(key);
      return value === undefined ? [] : [[key, Math.min(old, value)]];
    }),
  );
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
  readonly init: boolean;
  readonly force: boolean;
  readonly update: boolean;
}

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FLAGS = new Set(['--init', '--force', '--update-baseline']);

type Parsed = { readonly options: Options; readonly error?: never } | { readonly options?: never; readonly error: string };

/** The options of `argv`, or the message of the first argument that is not one. */
function parseArgs(argv: readonly string[]): Parsed {
  let root = DEFAULT_ROOT;
  const rest = [...argv];
  for (let arg = rest.shift(); arg !== undefined; arg = rest.shift()) {
    if (arg === '--root') {
      const value = rest.shift();
      if (value === undefined) return { error: '--root needs a folder' };
      root = resolve(value);
    } else if (!FLAGS.has(arg)) {
      return { error: `unknown argument: ${arg}` };
    }
  }
  const has = (flag: string): boolean => argv.includes(flag);
  return { options: { root, init: has('--init'), force: has('--force'), update: has('--update-baseline') } };
}

function report(verdict: Verdict, io: Io): void {
  for (const item of verdict.added) io.err(`NEW   ${describe(item)}`);
  for (const [item, old] of verdict.grown) io.err(`GREW  ${describe(item)} (baseline ${String(old)})`);
  for (const [key, old, now] of verdict.improved) {
    io.out(`better: ${key} ${String(old)} -> ${String(now)} (run --update-baseline to lock it in)`);
  }
  for (const key of verdict.fixed) io.out(`fixed: ${key} (run --update-baseline to drop it)`);
}

function runInit(options: Options, current: readonly Measure[], io: Io): number {
  const target = join(options.root, BASELINE_NAME);
  if (existsSync(target) && !options.force) {
    io.err(`${BASELINE_NAME} exists: use --force to overwrite`);
    return 2;
  }
  writeBaseline(target, Object.fromEntries(current.map((item) => [keyOf(item), item.value])));
  io.out(`wrote ${BASELINE_NAME} with ${String(current.length)} tolerated violation(s)`);
  return 0;
}

function runUpdate(options: Options, current: readonly Measure[], io: Io): number {
  const target = join(options.root, BASELINE_NAME);
  const baseline = loadBaseline(target);
  const verdict = compare(current, baseline);
  if (failed(verdict)) {
    report(verdict, io);
    io.err('refusing to update: fix new/grown violations first');
    return 1;
  }
  writeBaseline(target, ratcheted(current, baseline));
  io.out(`${BASELINE_NAME} updated`);
  return 0;
}

function runCheck(options: Options, current: readonly Measure[], io: Io): number {
  const verdict = compare(current, loadBaseline(join(options.root, BASELINE_NAME)));
  report(verdict, io);
  if (failed(verdict)) {
    io.err('code caps FAILED: new or grown violations (see above)');
    return 1;
  }
  io.out(`code caps ok (${String(current.length)} tolerated violation(s) in the baseline)`);
  return 0;
}

function main(argv: readonly string[], io: Io = STDIO): number {
  const { options, error } = parseArgs(argv);
  if (options === undefined) {
    io.err(`code caps: ${error}`);
    return 2;
  }
  try {
    const current = measureRepo(options.root);
    if (options.init) return runInit(options, current, io);
    if (options.update) return runUpdate(options, current, io);
    return runCheck(options, current, io);
  } catch (error) {
    io.err(`code caps: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
}

export { CAPS, compare, countLines, loadBaseline, main, measureRepo, measureSource, ratcheted, writeBaseline };
export type { Measure, Verdict };

const entry = process.argv.at(1);
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  process.exitCode = main(process.argv.slice(2));
}
