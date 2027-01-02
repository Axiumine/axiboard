// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The packages server/ loads at run time: those of the engine are the desktop app's, at the versions it locks, and
// Knip is told to leave out only what the engine's bundle really loads (knip.json, ignoreDependencies of server/).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const REPO = path.join(__dirname, '..');
const json = (file) => JSON.parse(fs.readFileSync(path.join(REPO, file), 'utf8'));
/** What the engine's bundle is made of. */
const ENGINE = ['src/main', 'src/workers', 'src/common', 'shared/src'];
const IMPORT = /(?:from |require\(|import\()\s*['"]([^'"]+)['"]/g;
/** The package a specifier names: '@scope/name/sub' is '@scope/name'. */
const packageOf = (specifier) =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');

const imported = new Set(
  ENGINE.flatMap((folder) => fs.readdirSync(path.join(REPO, folder), { recursive: true, encoding: 'utf8' }).map((file) => path.join(REPO, folder, file)))
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file))
    .flatMap((file) => [...fs.readFileSync(file, 'utf8').matchAll(IMPORT)].map((match) => packageOf(match[1]))),
);

const server = json('server/package.json').dependencies;
const locked = json('package-lock.json').packages;
const own = json('server/package-lock.json').packages;
const hidden = json('knip.json').workspaces.server.ignoreDependencies;
/**
 * The packages of server/ that are its own, not the engine's: its interface's, and the headless terminal that draws a
 * session's screen for the engine (server/src/engine/screen-rows.ts), which the desktop app has no use for.
 */
const INTERFACE = /^(?:@axiboard\/|@opentui\/|@xterm\/headless$|react$)/;

test('a package of the engine is at the version the desktop app locks', () => {
  for (const [name, version] of Object.entries(server)) {
    if (!INTERFACE.test(name)) assert.equal(version, locked[`node_modules/${name}`]?.version, name);
  }
});

test('what Knip leaves out of server/ is loaded by the engine, or is a peer of what is', () => {
  const peers = new Set(hidden.filter((name) => imported.has(name)).flatMap((name) => Object.keys(own[`node_modules/${name}`]?.peerDependencies ?? {})));
  for (const name of hidden) {
    assert.ok(name in server, `${name} is not a dependency of server/`);
    assert.ok(imported.has(name) || peers.has(name), `${name}: nothing of the engine loads it`);
  }
});
