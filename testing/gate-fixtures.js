// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What the tests of the quality-gate scripts (scripts/check-*.ts, scripts/gates/, scripts/hooks.ts) share: the
// script loader, throw-away roots, stub tools that print canned output, and a git that ignores the caller's.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { registerHooks } = require('node:module');
const { spawnSync } = require('node:child_process');

const REPO = path.resolve(__dirname, '..');

// The scripts run as `node scripts/<name>.ts`, as ES modules whose types Node strips (a stripped type leaves a blank,
// so a position of the source is a position of what runs). The tests load them the same way: tsx would compile them
// to CommonJS, where the exports and the top-level await of these files change, and the coverage with them.
registerHooks({
  load(url, context, nextLoad) {
    const file = url.startsWith('file:') ? decodeURIComponent(new URL(url).pathname) : '';
    if (!file.startsWith(path.join(REPO, 'scripts') + path.sep) || !file.endsWith('.ts')) return nextLoad(url, context);
    return { format: 'module-typescript', source: fs.readFileSync(file), shortCircuit: true };
  },
});

/** @typedef {import('node:test').TestContext} TestContext */
/** @typedef {{ stdout?: string, stderr?: string, status?: number }} Canned what a stub prints, and how it ends */
/** @typedef {{ cwd?: string, env?: NodeJS.ProcessEnv, input?: string }} RunOptions */

/** The module of scripts/<name>. */
// eslint-disable-next-line no-unsanitized/method -- the path of this repository's own script
const loadScript = (/** @type {string} */ name) => import(pathToFileURL(path.join(REPO, 'scripts', name)).href);

/**
 * A new folder, removed when the test ends. Its real path: on macOS the temporary folder is behind a link
 * (/var is /private/var), and a script finds itself, and the files it is given, by their real paths.
 */
function tempDir(/** @type {TestContext} */ t, prefix = 'gate-') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

/** Writes `text` to `rel` under `root`, folders included. */
function put(/** @type {string} */ root, /** @type {string} */ rel, /** @type {string} */ text, mode = 0o644) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode });
  return file;
}

const read = (/** @type {string} */ root, /** @type {string} */ rel) => fs.readFileSync(path.join(root, rel), 'utf8');

/** An `io` that keeps what a script prints. */
function collect() {
  /** @type {string[]} */
  const out = [];
  /** @type {string[]} */
  const err = [];
  return {
    out,
    err,
    io: {
      out: (/** @type {string} */ line) => out.push(line),
      err: (/** @type {string} */ line) => err.push(line),
    },
  };
}

/** An `io` whose `out` throws `value`, which is not an Error: what a script does when something else throws. */
function collectThrowing(/** @type {unknown} */ value) {
  /** @type {string[]} */
  const err = [];
  return {
    err,
    io: {
      out: () => {
        throw value;
      },
      err: (/** @type {string} */ line) => err.push(line),
    },
  };
}

/**
 * An executable that prints canned output and exits with a canned status, whatever it is given:
 * `<file>.out` is its stdout and `<file>.err` its stderr.
 */
function cannedTool(/** @type {string} */ root, /** @type {string} */ rel, /** @type {Canned} */ { stdout = '', stderr = '', status = 0 } = {}) {
  const file = put(root, rel, `#!/bin/sh\ncat "$0.out"\ncat "$0.err" >&2\nexit ${String(status)}\n`, 0o755);
  fs.writeFileSync(`${file}.out`, stdout);
  fs.writeFileSync(`${file}.err`, stderr);
  return file;
}

/**
 * An executable called as `<tool> -p <project> ...` that prints, per project, the canned output of `byProject`
 * (`{ stdout, stderr }`) and keeps its arguments in `<file>.d/<key>.args`; `key` is the project with `/` as `_`.
 */
function perProjectTool(/** @type {string} */ root, /** @type {string} */ rel, /** @type {Record<string, Canned>} */ byProject) {
  const file = put(
    root,
    rel,
    [
      '#!/bin/sh',
      'k=$(printf "%s" "$2" | tr / _)',
      '{ pwd -P; printf "%s\\n" "$@"; } > "$0.d/$k.args"',
      'printf "%s" "$NODE_OPTIONS" > "$0.d/$k.env"',
      'cat "$0.d/$k.out" 2>/dev/null',
      'cat "$0.d/$k.err" >&2 2>/dev/null',
      'exit 0',
      '',
    ].join('\n'),
    0o755,
  );
  for (const [project, { stdout = '', stderr = '' }] of Object.entries(byProject)) {
    const key = project.replaceAll('/', '_');
    put(`${file}.d`, `${key}.out`, stdout);
    put(`${file}.d`, `${key}.err`, stderr);
  }
  return file;
}

/** The `tsc` the strict-types gate runs as `node <tsc> -p <project> ...`: canned output and status per project. */
function tscStub(/** @type {string} */ root, /** @type {Record<string, Canned>} */ byProject) {
  const file = put(
    root,
    'node_modules/typescript/bin/tsc',
    [
      "'use strict';",
      "const fs = require('node:fs');",
      "const project = process.argv[process.argv.indexOf('-p') + 1];",
      "const key = project.replaceAll('/', '_');",
      'const dir = `${__filename}.d`;',
      "fs.writeFileSync(`${dir}/${key}.args`, [process.cwd(), ...process.argv.slice(2)].join('\\n'));",
      'const canned = JSON.parse(fs.readFileSync(`${dir}/${key}.json`, "utf8"));',
      'process.stdout.write(canned.stdout);',
      'process.stderr.write(canned.stderr);',
      'process.exitCode = canned.status;',
      '',
    ].join('\n'),
  );
  for (const [project, canned] of Object.entries(byProject)) {
    const { stdout = '', stderr = '', status = 0 } = canned;
    put(`${file}.d`, `${project.replaceAll('/', '_')}.json`, JSON.stringify({ stdout, stderr, status }));
  }
  return file;
}

/** The arguments a stub of perProjectTool or tscStub got for `project`, the folder it ran in first. */
const argsOf = (/** @type {string} */ file, /** @type {string} */ project) => read(`${file}.d`, `${project.replaceAll('/', '_')}.args`).trim().split('\n');

/** The NODE_OPTIONS a stub of perProjectTool ran `project` with. */
const nodeOptionsOf = (/** @type {string} */ file, /** @type {string} */ project) => read(`${file}.d`, `${project.replaceAll('/', '_')}.env`);

/**
 * Git as a test needs it: none of the GIT_* variables a hook sets reach it, it does not look for a repository above
 * the temp folder, and it reads no global or system configuration. Restored when the test ends.
 */
function isolateGit(/** @type {TestContext} */ t) {
  const saved = { ...process.env };
  for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name];
  Object.assign(process.env, {
    GIT_CEILING_DIRECTORIES: os.tmpdir(),
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_CONFIG_NOSYSTEM: '1',
  });
  t.after(() => {
    for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
    Object.assign(process.env, saved);
  });
}

/**
 * Runs node as `npm run` does (Node alone strips types, no tsx): `args` are its arguments; `cwd` is where it starts;
 * `env` adds to the environment. Returns spawnSync's result, output as text.
 */
function node(/** @type {string[]} */ args, /** @type {RunOptions} */ { cwd = REPO, env = {}, input } = {}) {
  const options = (process.env.NODE_OPTIONS ?? '').split(/\s+/).filter((option) => option !== '' && !option.startsWith('--import'));
  const base = { ...process.env, ...env };
  if (options.length > 0) base.NODE_OPTIONS = options.join(' ');
  else delete base.NODE_OPTIONS;
  return spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', ...args], { cwd, env: base, input, encoding: 'utf8' });
}

/** Runs `node scripts/<name> ...args`; `from` is the root whose scripts/ holds the script. */
function cli(/** @type {string} */ name, /** @type {string[]} */ args, /** @type {RunOptions & { from?: string }} */ { cwd = REPO, env = {}, input, from = REPO } = {}) {
  return node([path.join(from, 'scripts', name), ...args], { cwd, env, input });
}

/**
 * Stubs of `names` ahead of everything on this process's PATH while the test runs (call isolateGit first, so the
 * two restore the same PATH). Each stub logs its arguments, a line per call, to `<dir>/<name>.log`, and fails,
 * printing what it was given with no line break, when `<dir>/failing` holds its arguments as a line.
 */
function pathStubs(/** @type {TestContext} */ t, /** @type {string[]} */ names) {
  const dir = tempDir(t, 'gate-bin-');
  for (const name of names) {
    const body = [
      '#!/bin/sh',
      'echo "$*" >> "$0.log"',
      `if grep -qx "$*" "${dir}/failing" 2>/dev/null; then`,
      '  printf "failed: %s" "$*"',
      '  exit 1',
      'fi',
      'exit 0',
      '',
    ];
    put(dir, name, body.join('\n'), 0o755);
  }
  const saved = process.env.PATH;
  process.env.PATH = `${dir}${path.delimiter}${saved}`;
  t.after(() => {
    process.env.PATH = saved;
  });
  return dir;
}

/** The calls a stub of pathStubs got: one string of arguments each. */
const callsOf = (/** @type {string} */ dir, /** @type {string} */ name) => (fs.existsSync(path.join(dir, `${name}.log`)) ? read(dir, `${name}.log`).trimEnd().split('\n') : []);

/** A new root whose scripts/ holds copies of `names` (paths under scripts/): a script finds its own root there. */
function copyScripts(/** @type {TestContext} */ t, /** @type {string[]} */ names) {
  const root = tempDir(t, 'gate-copy-');
  for (const name of names) put(root, path.join('scripts', name), fs.readFileSync(path.join(REPO, 'scripts', name), 'utf8'));
  return root;
}

/** Runs git in `cwd`; returns its stdout. */
function git(/** @type {string} */ cwd, /** @type {string[]} */ ...args) {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, as every hook of this repository
  const done = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (done.status !== 0) throw new Error(`git ${args.join(' ')}: ${done.stderr}`);
  return done.stdout;
}

/** Makes `root` a git repository with an identity of its own and no commit signing. */
function initRepo(/** @type {string} */ root) {
  git(root, 'init', '-q');
  git(root, 'config', 'user.name', 'Gate Test');
  git(root, 'config', 'user.email', 'gate@example.invalid');
  git(root, 'config', 'commit.gpgsign', 'false');
}

module.exports = { REPO, argsOf, callsOf, cannedTool, cli, collect, collectThrowing, copyScripts, node, git, initRepo, isolateGit, loadScript, nodeOptionsOf, pathStubs, perProjectTool, put, read, tempDir, tscStub };
