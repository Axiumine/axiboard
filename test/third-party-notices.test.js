// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// third-party-notices.js: the notices and the SBOM of what the app ships. The
// packages it copies (node_modules), the ones esbuild puts inside its bundles
// (devDependencies, so no list of the production packages has them) and the
// work copied by hand (third-party-extra.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { decideLicense, licenseTexts, bundledPackages, collectComponents, describePackages, buildNotices, renderNotices, renderSbom } = require('../scripts/third-party-notices');
const extra = require('../scripts/third-party-extra');
const pkg = require('../package.json');

const APP_DIR = path.join(__dirname, '..');

/** An app folder with `packages` installed: { 'node_modules/a': { version, license, dev, files } }. */
function fakeApp(t, packages) {
  const appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'third-party-'));
  t.after(() => fs.rmSync(appDir, { recursive: true, force: true }));
  const lock = { packages: { '': { name: 'app' } } };
  for (const [where, { version = '1.0.0', license, dev, files = { LICENSE: `licence of ${where}` } }] of Object.entries(packages)) {
    const dir = path.join(appDir, where);
    const name = where.replace(/^.*node_modules\//, '');
    lock.packages[where] = { version, license, ...(dev ? { dev: true } : {}) };
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version, license }));
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    }
  }
  fs.mkdirSync(path.join(appDir, 'public'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'package-lock.json'), JSON.stringify(lock));
  fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({ name: 'app', productName: 'App', version: '1.2.3' }));
  return appDir;
}

const metafile = (output, ...inputs) => ({ outputs: { [output]: { inputs: Object.fromEntries(inputs.map((i) => [i, { bytesInOutput: 1 }])) } } });
const noExtra = { choices: {}, texts: {}, copied: [] };

test('a permissive licence is accepted, and each part of an AND has to be', () => {
  assert.equal(decideLicense('a', 'MIT'), 'MIT');
  assert.equal(decideLicense('a', 'PSF-2.0'), 'PSF-2.0');
  assert.equal(decideLicense('a', '(MIT AND Zlib)'), 'MIT AND Zlib');
  assert.throws(() => decideLicense('a', '(MIT AND GPL-3.0-only)'), /a: .*GPL-3\.0-only/);
});

test('a copyleft, non-commercial, unknown or missing licence is refused', () => {
  for (const license of ['GPL-3.0-only', 'AGPL-3.0', 'LGPL-2.1', 'MPL-2.0', 'SSPL-1.0', 'CC-BY-NC-4.0', 'UNLICENSED', 'SEE LICENSE IN x', '', undefined]) {
    assert.throws(() => decideLicense('a', license), /^Error: a: /, String(license));
  }
});

test('a choice of licences needs one written down, which has to be one of them and accepted', () => {
  assert.throws(() => decideLicense('a', '(MIT OR GPL-3.0-or-later)', {}), /choose/);
  assert.equal(decideLicense('a', '(MIT OR GPL-3.0-or-later)', { a: 'MIT' }), 'MIT');
  assert.throws(() => decideLicense('a', '(MIT OR GPL-3.0-or-later)', { a: 'GPL-3.0-or-later' }), /GPL-3\.0-or-later/);
  assert.throws(() => decideLicense('a', '(MIT OR GPL-3.0-or-later)', { a: 'ISC' }), /ISC/);
});

test('the texts are the licences, notices and third-party notices, in folders too, but not code, icons or other packages', (t) => {
  const appDir = fakeApp(t, {
    'node_modules/a': {
      license: 'MIT',
      files: {
        'LICENSE.md': 'a',
        NOTICE: 'b',
        'THIRD-PARTY-NOTICES.md': 'c',
        'deps/lib/LICENSE': 'd',
        'licenses/LICENSE-d3': 'e',
        'lib/license_header.js': 'x',
        'icons/license.svg': 'x',
        'README.md': 'x',
        'node_modules/b/LICENSE': 'x',
      },
    },
  });
  assert.deepEqual(
    licenseTexts(path.join(appDir, 'node_modules/a')).map((f) => [f.file, f.text]),
    [
      ['LICENSE.md', 'a'],
      ['NOTICE', 'b'],
      ['THIRD-PARTY-NOTICES.md', 'c'],
      ['deps/lib/LICENSE', 'd'],
      ['licenses/LICENSE-d3', 'e'],
    ],
  );
});

test('the texts of a package are in the order of their names, whatever order the folder lists them in', (t) => {
  const appDir = fakeApp(t, { 'node_modules/a': { license: 'MIT', files: { LICENSE: 'a', NOTICE: 'b', 'docs/LICENSE': 'c' } } });
  const list = fs.readdirSync;
  const expected = ['LICENSE', 'NOTICE', 'docs/LICENSE'];
  for (const order of [(a, b) => (a.name < b.name ? -1 : 1), (a, b) => (a.name < b.name ? 1 : -1)]) {
    const mocked = t.mock.method(fs, 'readdirSync', (dir, options) => list.call(fs, dir, options).sort(order));
    assert.deepEqual(
      licenseTexts(path.join(appDir, 'node_modules/a')).map((f) => f.file),
      expected,
    );
    mocked.mock.restore();
  }
});

test('the licence of a package may be written as an object with a type, or not at all', (t) => {
  const appDir = fakeApp(t, { 'node_modules/a': { license: { type: 'MIT', url: 'https://example.com/mit' } }, 'node_modules/b': { license: 'MIT' } });
  const components = describePackages({ appDir, places: ['node_modules/a'], extra: noExtra });
  assert.deepEqual(
    components.map((c) => [c.name, c.license, c.used]),
    [['a', 'MIT', 'MIT']],
  );
  fs.writeFileSync(path.join(appDir, 'node_modules/b/package.json'), JSON.stringify({ name: 'b', version: '1.0.0' }));
  assert.throws(() => describePackages({ appDir, places: ['node_modules/b'], extra: noExtra }), /b: /);
});

test('the packages of a bundle come from its metafile, nested, scoped and behind a linked node_modules', () => {
  assert.deepEqual([...bundledPackages([metafile('public/a-bundle.js', 'public/a.js', 'node_modules/b/dist/i.js', 'node_modules/@s/c/i.js', 'node_modules/b/node_modules/d/i.js', '../../../main/apps/desktop/node_modules/e/i.js')])].sort(), [
    'node_modules/@s/c',
    'node_modules/b',
    'node_modules/b/node_modules/d',
    'node_modules/e',
  ]);
});

test('the app ships its production packages and the ones inside its bundles, not the other dev ones', (t) => {
  const appDir = fakeApp(t, {
    'node_modules/prod': { license: 'MIT' },
    'node_modules/bundled': { license: 'ISC', dev: true },
    'node_modules/tool': { license: 'GPL-3.0-only', dev: true },
  });
  const components = collectComponents({ appDir, metafiles: [metafile('public/a-bundle.js', 'node_modules/bundled/i.js')], extra: noExtra });
  assert.deepEqual(
    components.map((c) => [c.name, c.used, c.path]),
    [
      ['bundled', 'ISC', 'node_modules/bundled'],
      ['prod', 'MIT', 'node_modules/prod'],
    ],
  );
});

test('the packages of any list of places can be described, as the phone app does with its own', (t) => {
  const appDir = fakeApp(t, { 'node_modules/a': { license: 'MIT' }, 'node_modules/b': { license: 'Beerware' }, 'node_modules/c': { license: 'GPL-3.0-only' } });
  const components = describePackages({ appDir, places: ['node_modules/a', 'node_modules/b'], extra: noExtra });
  assert.deepEqual(
    components.map((c) => [c.name, c.used, c.texts.length]),
    [
      ['a', 'MIT', 1],
      ['b', 'Beerware', 1],
    ],
  );
  assert.throws(() => describePackages({ appDir, places: ['node_modules/c'], extra: noExtra }), /c: GPL-3\.0-only/);
});

test('a package the lockfile names but this computer does not install is not shipped', (t) => {
  const appDir = fakeApp(t, { 'node_modules/prod': { license: 'MIT' }, 'node_modules/other-os': { license: 'MIT' } });
  fs.rmSync(path.join(appDir, 'node_modules/other-os'), { recursive: true });
  assert.deepEqual(
    collectComponents({ appDir, metafiles: [], extra: noExtra }).map((c) => c.name),
    ['prod'],
  );
});

test('every problem is told at once: a licence not accepted and a package without its text', (t) => {
  const appDir = fakeApp(t, {
    'node_modules/copyleft': { license: 'GPL-3.0-only' },
    'node_modules/silent': { license: 'MIT', files: {} },
  });
  assert.throws(
    () => collectComponents({ appDir, metafiles: [], extra: noExtra }),
    (err) => {
      assert.match(err.message, /copyleft.*GPL-3\.0-only/);
      assert.match(err.message, /silent.*no licence text/);
      return true;
    },
  );
});

test('a text written by hand is used only for the version it was checked for', (t) => {
  const appDir = fakeApp(t, { 'node_modules/silent': { license: 'MIT', files: {} } });
  const texts = { 'silent@1.0.0': 'Copyright (c) Someone' };
  const [component] = collectComponents({ appDir, metafiles: [], extra: { ...noExtra, texts } });
  assert.deepEqual(
    component.texts.map((f) => f.text),
    ['Copyright (c) Someone'],
  );
  assert.throws(() => collectComponents({ appDir, metafiles: [], extra: { ...noExtra, texts: { 'silent@0.9.0': 'x' } } }), /silent.*no licence text/);
});

test('work copied by hand is listed with its text', (t) => {
  const appDir = fakeApp(t, {});
  const copied = [{ name: 'Icons', license: 'ISC', url: 'https://example.com', text: 'Copyright (c) Icons' }];
  const components = collectComponents({ appDir, metafiles: [], extra: { ...noExtra, copied } });
  assert.deepEqual(
    components.map((c) => [c.name, c.used, c.texts[0].text]),
    [['Icons', 'ISC', 'Copyright (c) Icons']],
  );
  assert.throws(() => collectComponents({ appDir, metafiles: [], extra: { ...noExtra, copied: [{ name: 'Icons', license: 'ISC', text: '' }] } }), /Icons.*no licence text/);
});

test('the notices give each component its version, the licence it is used under and its whole text', () => {
  const text = renderNotices(
    [
      {
        name: 'jszip',
        version: '3.10.2',
        license: '(MIT OR GPL-3.0-or-later)',
        used: 'MIT',
        url: 'https://example.com/jszip',
        texts: [
          { file: 'LICENSE', text: 'Line one\nLine two\n' },
          { file: 'NOTICE', text: 'Notice' },
        ],
      },
    ],
    { productName: 'App' },
  );
  assert.match(text, /jszip 3\.10\.2/);
  assert.match(text, /License: MIT \(offered under MIT OR GPL-3\.0-or-later\)/);
  assert.match(text, /https:\/\/example\.com\/jszip/);
  assert.match(text, /Line one\nLine two\n/);
  assert.match(text, /NOTICE/);
});

test('the SBOM is CycloneDX and lists the components and the programs in the app', () => {
  const component = { name: '@s/c', version: '1.0.0', license: '(MIT AND Zlib)', used: 'MIT AND Zlib', path: 'node_modules/@s/c', texts: [] };
  const programs = [{ name: 'gh', version: '2.0.0', license: 'MIT', purl: 'pkg:github/cli/cli@v2.0.0' }];
  const sbom = renderSbom([component, { name: 'Icons', used: 'ISC', texts: [] }, { name: 'Twice', used: 'MIT', texts: [] }, { name: 'Twice', used: 'ISC', texts: [] }], { productName: 'App', version: '1.2.3', programs });
  assert.equal(sbom.bomFormat, 'CycloneDX');
  assert.equal(sbom.specVersion, '1.5');
  assert.deepEqual([sbom.metadata.component.name, sbom.metadata.component.version], ['App', '1.2.3']);
  const by = Object.fromEntries(sbom.components.map((c) => [c.name, c]));
  assert.equal(by['@s/c'].purl, 'pkg:npm/%40s/c@1.0.0');
  assert.deepEqual(by['@s/c'].licenses, [{ expression: 'MIT AND Zlib' }]);
  assert.deepEqual(by.Icons.licenses, [{ license: { id: 'ISC' } }]);
  assert.equal(by.gh.purl, 'pkg:github/cli/cli@v2.0.0');
  const refs = sbom.components.map((c) => c['bom-ref']);
  assert.equal(new Set(refs).size, refs.length);
});

/** A fake app with one bundle and its metafile, and the folder both are read from. */
function builtApp(t) {
  const appDir = fakeApp(t, { 'node_modules/prod': { license: 'MIT' }, 'node_modules/bundled': { license: 'ISC', dev: true } });
  const outDir = path.join(appDir, 'build', 'licenses');
  fs.mkdirSync(path.join(outDir, 'meta'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'public', 'a-bundle.js'), '');
  fs.writeFileSync(path.join(outDir, 'meta', 'a.json'), JSON.stringify(metafile('public/a-bundle.js', 'node_modules/bundled/i.js')));
  return { appDir, outDir };
}

test('the build writes the notices, the SBOM and the packages they cover', (t) => {
  const { appDir, outDir } = builtApp(t);
  buildNotices({ appDir, outDir, extra: noExtra, programs: [] });
  assert.match(fs.readFileSync(path.join(outDir, 'THIRD-PARTY-NOTICES.txt'), 'utf8'), /licence of node_modules\/bundled/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(outDir, 'packages.json'), 'utf8')), ['bundled@1.0.0', 'prod@1.0.0']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(outDir, 'sbom.cdx.json'), 'utf8')).components.length, 2);
});

test('an app that was never bundled has no metafiles, and its scripts stop the notices', (t) => {
  const { appDir, outDir } = builtApp(t);
  fs.rmSync(path.join(outDir, 'meta'), { recursive: true });
  fs.mkdirSync(path.join(appDir, 'out'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'out', 'index.js'), '');
  assert.throws(() => buildNotices({ appDir, outDir, extra: noExtra, programs: [] }), /out\/index\.js: no metafile says what is inside/);
});

test('a bundle without a metafile stops the build, and leaves no older notices behind', (t) => {
  const { appDir, outDir } = builtApp(t);
  buildNotices({ appDir, outDir, extra: noExtra, programs: [] });
  fs.mkdirSync(path.join(appDir, 'out', 'renderer'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'out', 'renderer', 'new-bundle.js'), '');
  assert.throws(() => buildNotices({ appDir, outDir, extra: noExtra, programs: [] }), /new-bundle\.js.*metafile/);
  for (const file of ['THIRD-PARTY-NOTICES.txt', 'packages.json', 'sbom.cdx.json']) assert.equal(fs.existsSync(path.join(outDir, file)), false, file);
});

test('the files of out/ that are not scripts or styles need no metafile', (t) => {
  const { appDir, outDir } = builtApp(t);
  fs.mkdirSync(path.join(appDir, 'out', 'renderer'), { recursive: true });
  for (const file of ['index.html', 'bundle.js.map', 'icon.png']) fs.writeFileSync(path.join(appDir, 'out', 'renderer', file), '');
  assert.equal(buildNotices({ appDir, outDir, extra: noExtra, programs: [] }).length, 2);
});

test('every production package of the app has an accepted licence and its text', () => {
  // R24: DOMPurify is a devDependency the renderer build bundles: the notices find it in the build's metafile.
  const renderer = metafile('out/renderer/chunks/install.js', 'node_modules/dompurify/dist/purify.es.mjs');
  const components = collectComponents({ appDir: APP_DIR, metafiles: [renderer], extra });
  const used = Object.fromEntries(components.map((c) => [c.name, c.used]));
  assert.equal(used.jszip, 'MIT');
  assert.equal(used.dompurify, 'Apache-2.0');
  for (const name of ['isarray', 'lazy-val', 'qrcode-generator', 'crew', 'Freefall', 'koffi', 'transcribe-cpp', 'Colour themes', 'Lucide', 'Boxicons', 'Material Icons', 'msitarzewski/agency-agents']) {
    assert.ok(used[name], `${name} is not in the notices`);
  }
  assert.ok(components.every((c) => c.texts.length && c.texts.every((f) => f.text.trim())));
});

test('npm run bundle writes every metafile and then the notices, as every build runs it', () => {
  const { scripts } = pkg;
  // R24: the editor and the JSONC parser are in the pages' Vite build (build:renderer), whose plugin writes renderer.json.
  for (const name of ['bundle:pptx']) assert.match(scripts[name], /--metafile=build\/licenses\/meta\/[a-z]+\.json/, name);
  assert.ok(!scripts['bundle:codemirror'] && !scripts['bundle:jsonc'], 'no separate editor or JSONC bundle');
  assert.match(scripts.bundle, /&& npm run build:renderer &&/);
  const vite = fs.readFileSync(path.join(__dirname, '..', 'vite.config.mts'), 'utf8');
  assert.match(vite, /licenseMeta\(\{[\s\S]*metaFile: META_FILE/);
  assert.match(vite, /const META_FILE = path\.join\(APP_DIR, 'build\/licenses\/meta\/renderer\.json'\)/);
  assert.match(scripts.bundle, /&& npm run bundle:notices$/);
  assert.equal(scripts['bundle:notices'], 'node scripts/third-party-notices.js');
  // No script publishes: a release is made by the workflow of a tag.
  for (const name of ['build', 'build:mac', 'build:mac:arm64', 'build:win', 'build:linux']) {
    assert.match(scripts[name], /^npm run bundle && electron-builder /, name);
    assert.match(scripts[name], / --publish never/, name);
  }
  assert.equal(scripts.release, undefined);
});
