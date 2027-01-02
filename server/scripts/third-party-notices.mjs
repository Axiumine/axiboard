#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The licences of what Axiboard Server ships, in dist/licenses: THIRD-PARTY-NOTICES.txt, packages.json and
// sbom.cdx.json, as scripts/third-party-notices.js writes the desktop app's, with its rules. npm run build runs it after
// the bundles: it stops the build on a licence that is not accepted, on a package without its text, and on a script of
// dist/out that no metafile of dist/licenses/meta describes.
//
// The components are:
//   - the production packages of server/;
//   - the packages esbuild put inside the bundles, from the root's node_modules too (the engine is src/main);
//   - the packages the bundles leave outside and load at run time, with all they need: the native modules.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire, isBuiltin } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const Desktop = require('../../scripts/third-party-notices.js');
const extra = require('../../scripts/third-party-extra.js');
// What is compiled into the desktop's PDF engine, which the server does not carry.
const PDF_ENGINE = new Set(
  require('../../scripts/pdfium-licenses.js')
    .components()
    .map((component) => component.name),
);

const SERVER = join(dirname(fileURLToPath(import.meta.url)), '..');
/** What the server does not load: the stand-in takes the place of Electron, and our own modules have our licence. */
const NOT_SHIPPED = new Set(['electron', '@axiboard/shared']);
/**
 * OpenTUI's native library has a minimal FFmpeg in it, under the LGPL: accepted for these packages alone, which must
 * carry the licence's text and say where the source is (SOURCE_OFFER). The LGPL lets the user rebuild the library with
 * an FFmpeg of their own, from OpenTUI's source and FFmpeg's.
 */
const EXCEPTIONS = {
  '@opentui/core-linux-x64': ['LGPL-2.1-or-later'],
  '@opentui/core-linux-arm64': ['LGPL-2.1-or-later'],
};
const SOURCE_OFFER = 'FFMPEG-SOURCE.md';
const ABOUT = ['The programs it carries have theirs in files of their own: Node.js, the GitHub CLI, the GitLab CLI,', 'herdr-core and git-mq, whose Rust crates and libraries are listed below.'];

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const posix = (path) => path.split(sep).join('/');

/** The folder of the package `name` as Node finds it from `folder`, up to `top`; undefined when it is not installed. */
function find(name, folder, top) {
  const found = join(folder, 'node_modules', name);
  if (existsSync(join(found, 'package.json'))) return found;
  // The second is the root of the disk, reached when `top` is not above `folder`.
  if (folder === top || folder === dirname(folder)) return undefined;
  return find(name, dirname(folder), top);
}

/** The package an import names: '@scope/name/sub' is '@scope/name'. Undefined for a file, a built-in, what is not shipped. */
function packageOf(specifier) {
  if (/^[./]/.test(specifier) || isBuiltin(specifier)) return undefined;
  const name = specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');
  return NOT_SHIPPED.has(name) ? undefined : name;
}

/** The production packages of server/'s own lockfile that are installed, as paths from `server`. */
function ownPackages(server) {
  const { packages } = readJson(join(server, 'package-lock.json'));
  return Object.entries(packages)
    .filter(([place, entry]) => place.startsWith('node_modules/') && !entry.dev && !entry.link && existsSync(join(server, place, 'package.json')))
    .map(([place]) => place);
}

/** The package a file is of: '../node_modules/ws' for '../node_modules/ws/lib/a.js'; undefined outside node_modules. */
function placeOf(input) {
  const parts = input.split('/');
  const at = parts.lastIndexOf('node_modules');
  if (at < 0) return undefined;
  return parts.slice(0, at + (String(parts[at + 1]).startsWith('@') ? 3 : 2)).join('/');
}

/** The packages whose files are inside a bundle. An input is a path from `server`. */
function bundled(metafiles) {
  const inputs = metafiles.flatMap((meta) => Object.values(meta.outputs).flatMap((output) => Object.keys(output.inputs)));
  return inputs.map(placeOf).filter((place) => place !== undefined);
}

/** The packages the bundles load at run time. */
function external(metafiles) {
  const imports = metafiles.flatMap((meta) => Object.values(meta.outputs).flatMap((output) => output.imports ?? []));
  return [...new Set(imports.filter((one) => one.external).map((one) => packageOf(one.path)))].filter((name) => name !== undefined);
}

/** What a package needs at run time: its dependencies, and the optional ones that are installed. */
function needs(folder) {
  const { dependencies = {}, optionalDependencies = {} } = readJson(join(folder, 'package.json'));
  return [...Object.keys(dependencies), ...Object.keys(optionalDependencies)];
}

/**
 * The packages of `names`, found from server/ or else from the root, and all they need, as folders.
 * A name with no folder is an optional package of another system, or one a bundle only asks about.
 */
function loaded(names, { server, root }) {
  const folders = new Set();
  const queue = names.map((name) => find(name, server, root)).filter((folder) => folder !== undefined);
  while (queue.length > 0) {
    const folder = queue.pop();
    if (folders.has(folder)) continue;
    folders.add(folder);
    queue.push(
      ...needs(folder)
        .map((name) => find(name, folder, root))
        .filter((found) => found !== undefined),
    );
  }
  return [...folders];
}

/** Every package the server ships, as a path from `server`. */
function places(metafiles, { server, root }) {
  const all = [...ownPackages(server), ...bundled(metafiles), ...loaded(external(metafiles), { server, root }).map((folder) => posix(relative(server, folder)))];
  return new Set(all.filter((place) => !place.endsWith('node_modules/@axiboard/shared')));
}

/**
 * Puts beside the licences of a package with the LGPL the offer of its source, and the patents and the authors of what is
 * inside it; stops when the LGPL's text or the offer is missing.
 */
function offerSource(component, server) {
  const folder = join(server, component.path);
  const lgpl = component.texts.some(({ text }) => text.includes('GNU LESSER GENERAL PUBLIC LICENSE'));
  if (!lgpl || !existsSync(join(folder, SOURCE_OFFER))) throw new Error(`${component.name}: the LGPL asks for its text and for where the source is (${SOURCE_OFFER}), and the package has not both`);
  const beside = [...readdirSync(folder).filter((name) => /^(?:PATENTS|AUTHORS)/.test(name)), SOURCE_OFFER];
  return { ...component, texts: [...component.texts, ...beside.map((file) => ({ file, text: readFileSync(join(folder, file), 'utf8') }))] };
}

/** The programs the server's packages carry: Node, and those the desktop app carries too. */
export function shippedPrograms() {
  const { version } = readJson(join(SERVER, 'node-version.json'));
  return [{ name: 'Node.js', version, license: 'MIT', purl: `pkg:generic/node@${version}` }, ...Desktop.carriedPrograms('linux')];
}

/** Every component the server ships, with its licence: stops on one that is not accepted or has no text. */
export function components({ server = SERVER, root = resolve(server, '..'), metafiles = [] } = {}) {
  const rules = { choices: extra.choices, texts: extra.texts, copied: extra.copied.filter((work) => !PDF_ENGINE.has(work.name)), exceptions: EXCEPTIONS };
  const described = Desktop.describePackages({ appDir: server, places: places(metafiles, { server, root }), extra: rules });
  return described.map((component) => (component.name in EXCEPTIONS ? offerSource(component, server) : component));
}

/** Writes the three files in dist/licenses and answers the components they cover. */
export function buildNotices({ server = SERVER, root = resolve(server, '..'), programs = shippedPrograms() } = {}) {
  const out = join(server, 'dist', 'licenses');
  const files = { notices: join(out, 'THIRD-PARTY-NOTICES.txt'), packages: join(out, 'packages.json'), sbom: join(out, 'sbom.cdx.json') };
  // Older ones must not pass for this build's when it stops below.
  for (const file of Object.values(files)) rmSync(file, { force: true });
  const { version } = readJson(join(server, 'package.json'));
  const covered = components({ server, root, metafiles: Desktop.readMetafiles(server, out, join('dist', 'out')) });
  const packages = [...new Set(covered.filter((component) => component.path).map((component) => `${component.name}@${component.version}`))].sort((a, b) => a.localeCompare(b));
  mkdirSync(out, { recursive: true });
  writeFileSync(files.notices, Desktop.renderNotices(covered, { productName: 'Axiboard Server', about: ABOUT }));
  writeFileSync(files.packages, `${JSON.stringify(packages, null, 2)}\n`);
  writeFileSync(files.sbom, `${JSON.stringify(Desktop.renderSbom(covered, { productName: 'Axiboard Server', version, programs }), null, 2)}\n`);
  return covered;
}

/** Says how many components the notices cover, or why they cannot be made. Answers the exit status. */
export function main({ build = buildNotices, out = console.log, err = console.error } = {}) {
  try {
    out(`third-party notices: ${build().length} components`);
    return 0;
  } catch (error) {
    err(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

// Run, not imported.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // The folder of server/ is this one's parent when none is given.
  process.exitCode = main({ build: () => buildNotices({ server: process.argv[2] }) });
}
