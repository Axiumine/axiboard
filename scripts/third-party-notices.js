// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// third-party-notices.js — writes the licences of the software the app ships,
// in build/licenses (not in git):
//
//   THIRD-PARTY-NOTICES.txt  every component with its whole licence text,
//                            put in the app by after-pack-licenses.js
//   packages.json            the packages the notices cover (name@version),
//                            which after-pack-licenses.js checks the packed
//                            app against
//   sbom.cdx.json            the same components and the programs the app
//                            carries, as a CycloneDX SBOM for the release
//
// The components are:
//   - the production packages, which electron-builder copies into the app;
//   - the packages esbuild puts inside the bundles in out/renderer. They are
//     devDependencies, so no list of the production packages has them: they
//     come from the metafiles the bundles write in build/licenses/meta;
//   - the work copied by hand (third-party-extra.js).
//
// npm run bundle runs it after the bundles, so every build has it. It stops
// the build when a component has no text, or a licence that is not accepted
// below: check that licence (and what it asks for) before adding it.

const fs = require('fs');
const path = require('path');

/**
 * A licence or notice file of a package.
 * @typedef {{ file: string, text: string }} TextFile
 */

/**
 * A package or copied work in the notices. `used` is set by describePackages.
 * @typedef {{ name: string, version?: string, license?: string | undefined, path?: string, purl?: string | undefined, url?: string | undefined, note?: string | undefined, texts: TextFile[], used?: string }} Component
 */

/**
 * What third-party-extra.js holds: the licence chosen where a package offers
 * several, the text of packages that ship none, and the work copied by hand.
 * @typedef {{ choices: Record<string, string>, texts: Record<string, string>, copied: { name: string, version?: string, license: string, url?: string, note?: string, purl?: string, text: string }[], exceptions?: Record<string, string[]> }} Extra
 */

/**
 * A program the app carries (the SBOM lists it).
 * @typedef {{ name: string, version: string, license: string, purl: string }} Program
 */

/**
 * An esbuild metafile, as far as this file reads it.
 * @typedef {{ outputs: Record<string, { inputs: Record<string, unknown> }> }} Metafile
 */

/** What `err.message` reads, of anything that was thrown. @type {(err: unknown) => unknown} */
const messageOf = (err) => Reflect.get(Object(err), 'message');

const APP_DIR = path.join(__dirname, '..');
const OUT_DIR = path.join(APP_DIR, 'build', 'licenses');
const OUTPUTS = { notices: 'THIRD-PARTY-NOTICES.txt', packages: 'packages.json', sbom: 'sbom.cdx.json' };

// Permissive licences: they ask for their notice, which the apps carry.
// OFL-1.1 is for fonts: it lets an app carry them.
const ACCEPTED = new Set([
  '0BSD',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Beerware',
  'BlueOak-1.0.0',
  'ISC',
  'MIT',
  'OFL-1.1',
  'Python-2.0',
  // PSF-2.0 is the Python Software Foundation licence under its other SPDX name (argparse 2.x).
  'PSF-2.0',
  'Unlicense',
  'Zlib',
]);

/**
 * A licence expression without its outer parentheses.
 * @param {string | undefined} expression
 * @returns {string}
 */
const bare = (expression) =>
  String(expression || '')
    .trim()
    .replace(/^\((.*)\)$/, '$1');

/**
 * The licence a package is used under ('MIT', 'MIT AND Zlib'), or an error when it is not accepted.
 * @param {string} name
 * @param {string | undefined} expression
 * @param {Record<string, string>} [choices]
 * @param {string[]} [allowed] licences accepted for this package alone (server/'s OpenTUI, under the LGPL)
 * @returns {string}
 */
function decideLicense(name, expression, choices = {}, allowed = []) {
  const license = bare(expression);
  if (!license) throw new Error(`${name}: it names no licence`);
  const offered = license.split(' OR ').map(bare);
  let used = license;
  if (offered.length > 1) {
    const choice = choices[name];
    if (!choice) throw new Error(`${name}: choose one of ${license} in third-party-extra.js`);
    if (!offered.includes(choice)) throw new Error(`${name}: ${choice} is not one of ${license}`);
    used = choice;
  }
  const refused = used
    .split(' AND ')
    .map(bare)
    .filter((id) => !ACCEPTED.has(id) && !allowed.includes(id));
  if (refused.length) throw new Error(`${name}: ${refused.join(', ')} is not an accepted licence`);
  return used;
}

const TEXT_NAME = /^((un)?licen[sc]e|copying|notice)([-._ ]|$)/i;
const THIRD_PARTY_NAME = /^third[-_ ]?party[-_ ]?(notices?|licen[sc]es?)([-._ ]|$)/i;
const NOT_TEXT = /\.(c?js|mjs|ts|json|svg|png|html|css|map)$/i;

/**
 * The licence and notice files of a package, its own folders included: [{ file, text }].
 * @param {string} dir
 * @returns {TextFile[]}
 */
function licenseTexts(dir) {
  /** @type {TextFile[]} */
  const found = [];
  /** @param {string} folder */
  const walk = (folder) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') walk(full);
      } else if ((TEXT_NAME.test(entry.name) || THIRD_PARTY_NAME.test(entry.name)) && !NOT_TEXT.test(entry.name)) {
        found.push({ file: path.relative(dir, full).split(path.sep).join('/'), text: fs.readFileSync(full, 'utf8') });
      }
    }
  };
  walk(dir);
  return found.sort((a, b) => (a.file < b.file ? -1 : 1));
}

/**
 * Where the packages inside the bundles are ('node_modules/@lezer/lr'), from esbuild's metafiles.
 * @param {Metafile[]} metafiles
 * @returns {Set<string>}
 */
function bundledPackages(metafiles) {
  /** @type {Set<string>} */
  const places = new Set();
  for (const meta of metafiles) {
    for (const output of Object.values(meta.outputs)) {
      for (const input of Object.keys(output.inputs)) {
        // A linked node_modules shows as ../…/node_modules: the place starts at the first one.
        // eslint-disable-next-line security/detect-unsafe-regex -- bounded input: the path of a file the build's own metafile names
        const m = /(?:^|\/)(node_modules\/(?:.*\/node_modules\/)?(?:@[^/]+\/)?[^/]+)\//.exec(input);
        if (m) places.add(String(m[1]));
      }
    }
  }
  return places;
}

/**
 * Every component the app ships: see describePackages.
 * @param {{ appDir: string, metafiles: Metafile[], extra: Extra }} options
 * @returns {Component[]}
 */
function collectComponents({ appDir, metafiles, extra }) {
  /** @type {{ packages: Record<string, { dev?: boolean }> }} */
  const { packages } = JSON.parse(fs.readFileSync(path.join(appDir, 'package-lock.json'), 'utf8'));
  const places = bundledPackages(metafiles);
  for (const [place, entry] of Object.entries(packages)) {
    // One for another system is in the lockfile but not installed, so not in the app either.
    if (place && !entry.dev && fs.existsSync(path.join(appDir, place, 'package.json'))) places.add(place);
  }
  return describePackages({ appDir, places, extra });
}

/**
 * The packages in `places` and the copied work, sorted by name, with their
 * licences and texts; one error with all the problems when there are any. The
 * phone app's list is made with it too (scripts/build-licenses.cjs of the phone app).
 * @param {{ appDir: string, places: Iterable<string, unknown, unknown>, extra: Extra }} options
 * @returns {Component[]}
 */
function describePackages({ appDir, places, extra }) {
  /** @type {string[]} */
  const problems = [];
  /** @type {Component[]} */
  const components = [];
  /** @param {Component} component */
  const add = (component) => {
    try {
      component.used = decideLicense(component.name, component.license, extra.choices, extra.exceptions?.[component.name]);
    } catch (err) {
      problems.push(String(messageOf(err)));
    }
    const which = component.version ? `${component.name}@${component.version}` : component.name;
    if (!component.texts.some((f) => f.text && f.text.trim())) problems.push(`${which}: no licence text (add it to third-party-extra.js, or to build-licenses.cjs for the phone app)`);
    components.push(component);
  };

  for (const place of places) {
    const dir = path.join(appDir, place);
    /** @type {{ name: string, version: string, license?: string | { type?: string } }} */
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const { name, version } = manifest;
    const license = typeof manifest.license === 'string' ? manifest.license : manifest.license && manifest.license.type;
    const own = licenseTexts(dir);
    const written = extra.texts[`${name}@${version}`];
    add({
      name,
      version,
      license,
      path: place,
      url: `https://www.npmjs.com/package/${name}/v/${version}`,
      texts: own.length || !written ? own : [{ file: 'LICENSE', text: written }],
    });
  }
  for (const { name, version, license, url, note, purl, text } of extra.copied) {
    add({ name, ...(version ? { version } : {}), license, url, note, purl, texts: [{ file: 'LICENSE', text }] });
  }

  if (problems.length) throw new Error(`The licences of what the app ships have problems:\n  ${problems.join('\n  ')}`);
  /** @param {Component} c */
  const key = (c) => `${c.name.toLowerCase()}@${c.version || ''}@${c.path || ''}`;
  return components.sort((a, b) => (key(a) < key(b) ? -1 : 1));
}

// What the desktop app carries beside the packages: the programs, with licences in files of their own.
const PROGRAMS = ['The programs it carries have theirs in files of their own: Electron and', 'Chromium (FFmpeg included), the GitHub CLI, the GitLab CLI and, on macOS and Linux, herdr-core and', 'git-mq, whose Rust crates and libraries are listed below.'];

/**
 * The text of THIRD-PARTY-NOTICES.txt.
 * @param {Component[]} components
 * @param {{ productName: string, about?: string[] }} product `about`: what it says of the programs, the desktop's by default
 * @returns {string}
 */
function renderNotices(components, { productName, about = PROGRAMS }) {
  const rule = '='.repeat(78);
  /** @type {string[]} */
  const parts = [`Third-party notices of ${productName}`, '', `${productName} includes the software below, each part under its own licence.`, ...about, ''];
  for (const c of components) {
    const offered = bare(c.license);
    const under = offered && offered !== c.used ? ` (offered under ${offered})` : '';
    parts.push(rule, c.version ? `${c.name} ${c.version}` : c.name);
    parts.push(`License: ${c.used}${under}`);
    if (c.url) parts.push(c.url);
    if (c.note) parts.push(c.note);
    parts.push(rule, '');
    for (const { file, text } of c.texts) parts.push(`--- ${file}`, '', text.replace(/\r\n/g, '\n').trimEnd(), '');
  }
  return `${parts.join('\n')}\n`;
}

/**
 * A licence in CycloneDX form: an expression or an id.
 * @param {string} license
 */
const sbomLicense = (license) => (/ (AND|OR) /.test(license) ? { expression: license } : { license: { id: license } });

/**
 * The CycloneDX SBOM of the components and the programs the app carries.
 * @param {Component[]} components
 * @param {{ productName: string, version: string, programs: Program[] }} app
 */
function renderSbom(components, { productName, version, programs }) {
  /** @type {Map<string, number>} */
  const seen = new Map();
  // A work copied under two licences is there twice, and each reference names one component.
  /** @param {string} ref */
  const once = (ref) => {
    const times = (seen.get(ref) ?? 0) + 1;
    seen.set(ref, times);
    return times === 1 ? ref : `${ref}#${times}`;
  };
  const entries = components.map((c) => ({
    type: 'library',
    'bom-ref': c.path || c.purl || once(`copied:${c.name}`),
    name: c.name,
    ...(c.version ? { version: c.version } : {}),
    licenses: [sbomLicense(String(c.used))],
    ...(c.path ? { purl: `pkg:npm/${c.name.replace(/^@/, '%40')}@${c.version}` } : {}),
    ...(c.purl ? { purl: c.purl } : {}),
  }));
  for (const p of programs) {
    entries.push({ type: 'application', 'bom-ref': p.purl, name: p.name, version: p.version, licenses: [sbomLicense(p.license)], purl: p.purl });
  }
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    version: 1,
    metadata: { component: { type: 'application', 'bom-ref': 'app', name: productName, version } },
    components: entries,
  };
}

/**
 * The programs that both the desktop app and server/ carry, on the system they are built on.
 * @param {string} platform
 * @returns {Program[]}
 */
function carriedPrograms(platform) {
  // The after-pack files add their exports with Object.assign, which TypeScript does not follow: say what they are.
  /** @type {{ HC_VERSION: string }} */
  const { HC_VERSION } = require(path.join(__dirname, 'after-pack-herdr'));
  /** @type {{ GH_VERSION: string }} */
  const { GH_VERSION } = require(path.join(__dirname, 'after-pack-gh'));
  /** @type {{ GLAB_VERSION: string }} */
  const { GLAB_VERSION } = require(path.join(__dirname, 'after-pack-glab'));
  /** @type {{ GIT_MQ_REV: string }} */
  const { GIT_MQ_REV } = require(path.join(__dirname, 'after-pack-git-mq'));
  return [
    { name: 'GitHub CLI', version: GH_VERSION, license: 'MIT', purl: `pkg:github/cli/cli@v${GH_VERSION}` },
    { name: 'GitLab CLI', version: GLAB_VERSION, license: 'MIT', purl: `pkg:gitlab/gitlab-org/cli@v${GLAB_VERSION}` },
    ...(platform === 'win32'
      ? []
      : [
          { name: 'herdr-core', version: HC_VERSION, license: 'Apache-2.0', purl: `pkg:github/herdrdev/herdr-core@v${HC_VERSION}` },
          { name: 'git-mq', version: GIT_MQ_REV, license: 'MIT', purl: `pkg:github/stefanpenner/git-mq@${GIT_MQ_REV}` },
        ]),
  ];
}

/**
 * TinyASR, which runs speech models of dictation, at the commit it is compiled from: the desktop app and server/ carry it.
 * @returns {Program}
 */
function tinyAsrEntry() {
  /** @type {{ TINYASR_REV: string }} */
  const { TINYASR_REV } = require(path.join(__dirname, 'after-pack-tinyasr'));
  return { name: 'TinyASR', version: TINYASR_REV, license: 'Apache-2.0', purl: `pkg:github/dkaraush/tinyasr@${TINYASR_REV}` };
}

/**
 * The programs the desktop app carries: Electron, TinyASR and those of carriedPrograms.
 * @param {string} [platform]
 * @returns {Program[]}
 */
function shippedPrograms(platform = process.platform) {
  const electron = require('electron/package.json').version;
  return [{ name: 'Electron', version: electron, license: 'MIT', purl: `pkg:npm/electron@${electron}` }, ...carriedPrograms(platform), tinyAsrEntry()];
}

/**
 * Every .js, .mjs and .css under `dir`, as paths relative to `base` (POSIX).
 * @param {string} dir
 * @param {string} base
 * @returns {string[]}
 */
function scriptsUnder(dir, base) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return scriptsUnder(full, base);
    return /\.(js|mjs|css)$/.test(entry.name) ? [path.relative(base, full).split(path.sep).join('/')] : [];
  });
}

/**
 * The metafiles of the build (esbuild's, and renderer-copy.json for the copied
 * files), or an error for a script or style in out/ that none of them says
 * what is inside. Outputs are matched by their path from the app folder
 * ('out/renderer/codemirror-bundle.js'), as esbuild writes them.
 * @param {string} appDir
 * @param {string} outDir
 * @param {string} [built] the folder of the build, from `appDir`
 * @returns {Metafile[]}
 */
function readMetafiles(appDir, outDir, built = 'out') {
  const metaDir = path.join(outDir, 'meta');
  const files = fs.existsSync(metaDir) ? fs.readdirSync(metaDir).filter((f) => f.endsWith('.json')) : [];
  /** @type {Metafile[]} */
  const metafiles = files.map((f) => JSON.parse(fs.readFileSync(path.join(metaDir, f), 'utf8')));
  const described = new Set(metafiles.flatMap((m) => Object.keys(m.outputs)).map((f) => f.split(path.sep).join('/').replace(/^\.\//, '')));
  const missing = scriptsUnder(path.join(appDir, built), appDir).filter((f) => !described.has(f));
  if (missing.length) throw new Error(`${missing.join(', ')}: no metafile says what is inside (npm run bundle writes them in build/licenses/meta)`);
  return metafiles;
}

/**
 * Write the notices, the package list and the SBOM in `outDir`.
 * @param {{ appDir?: string, outDir?: string, extra?: Extra, programs?: Program[] }} [options]
 * @returns {Component[]} the components they cover
 */
function buildNotices({ appDir = APP_DIR, outDir = OUT_DIR, extra = require('./third-party-extra'), programs = shippedPrograms() } = {}) {
  // Older ones must not pass for this build's when it stops below.
  for (const file of Object.values(OUTPUTS)) fs.rmSync(path.join(outDir, file), { force: true });
  /** @type {{ productName: string, version: string }} */
  const { productName, version } = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
  const components = collectComponents({ appDir, metafiles: readMetafiles(appDir, outDir), extra });
  const packages = [...new Set(components.filter((c) => c.path).map((c) => `${c.name}@${c.version}`))].sort();
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, OUTPUTS.notices), renderNotices(components, { productName }));
  fs.writeFileSync(path.join(outDir, OUTPUTS.packages), `${JSON.stringify(packages, null, 2)}\n`);
  fs.writeFileSync(path.join(outDir, OUTPUTS.sbom), `${JSON.stringify(renderSbom(components, { productName, version, programs }), null, 2)}\n`);
  return components;
}

/**
 * The command: writes the notices and says how many components they cover.
 * @param {{ build?: () => Component[], log?: (line: string) => void, error?: (line: string) => void }} [io]
 * @returns {number} the exit code
 */
function main({ build = buildNotices, log = console.log, error = console.error } = {}) {
  try {
    log(`third-party notices: ${build().length} components`);
    return 0;
  } catch (err) {
    error(String(messageOf(err)));
    return 1;
  }
}

if (require.main === module) process.exitCode = main();

module.exports = {
  OUT_DIR,
  OUTPUTS,
  decideLicense,
  licenseTexts,
  bundledPackages,
  collectComponents,
  describePackages,
  readMetafiles,
  renderNotices,
  renderSbom,
  carriedPrograms,
  tinyAsrEntry,
  shippedPrograms,
  buildNotices,
  main,
};
