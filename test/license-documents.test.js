// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// license-documents.js: the licences the app shows, where each system's app has
// them (after-pack-licenses.js puts them there) and where the source does. The
// window asks for a document by its id, never by a path.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createLicenseDocuments, ABOUT } = require(srcPaths.file('license-documents'));
const pkg = require('../package.json');

const read = (file) => fs.readFileSync(srcPaths.file(file), 'utf8');

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/** The documents of an app in a folder of its own: `files` are written under it. */
function documents(t, { platform = 'darwin', arch = 'x64', packaged = true, files = [], openPath = async () => '' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'license-documents-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const file of files) write(path.join(root, file), `text of ${file}`);
  const docs = createLicenseDocuments({
    packaged,
    platform,
    arch,
    openPath,
    resourcesPath: path.join(root, 'resources'),
    execDir: path.join(root, 'exec'),
    appDir: path.join(root, 'repo'),
  });
  return { docs, root };
}

const LICENSES = ['LICENSE.txt', 'THIRD-PARTY-NOTICES.txt'].map((f) => `resources/licenses/${f}`);
const HERDR = ['LICENSE', 'THIRD-PARTY-NOTICES'].map((f) => `resources/licenses/herdr-core/${f}`);
const BESIDE = ['exec/LICENSE.electron.txt', 'exec/LICENSES.chromium.html'];
const PACKED = {
  darwin: [...LICENSES, ...HERDR, 'resources/bin/gh.LICENSE', 'resources/bin/glab.LICENSE', 'resources/bin/git-mq.LICENSE', 'resources/licenses/electron/LICENSE', 'resources/licenses/electron/LICENSES.chromium.html'],
  linux: [...LICENSES, ...HERDR, 'resources/bin/gh.LICENSE', 'resources/bin/glab.LICENSE', 'resources/bin/git-mq.LICENSE', ...BESIDE],
  win32: [...LICENSES, ...HERDR, 'resources/bin/gh.LICENSE', 'resources/bin/glab.LICENSE', ...BESIDE],
};

test('every document is found where the packed app of each system has it', (t) => {
  for (const [platform, files] of Object.entries(PACKED)) {
    const { docs } = documents(t, { platform, files });
    const list = docs.list();
    assert.deepEqual(
      list.filter((d) => !d.available),
      [],
      platform,
    );
    assert.equal(list.filter((d) => d.id !== 'speech-models').length, files.length, `${platform}: a file no document shows, or the other way round`);
    const texts = list.filter((d) => d.kind === 'text').map((d) => docs.read(d.id).text);
    assert.equal(new Set(texts).size, texts.length, `${platform}: two documents show one file`);
  }
});

test("the bundled GitLab CLI's licence is listed beside the GitHub CLI's, and shows its own file", (t) => {
  const { docs } = documents(t, { files: PACKED.linux });
  const ids = docs.list().map((d) => d.id);
  assert.equal(ids.indexOf('glab'), ids.indexOf('gh') + 1);
  assert.equal(docs.list().find((d) => d.id === 'glab').title, 'GitLab CLI');
  assert.equal(docs.read('glab').text, 'text of resources/bin/glab.LICENSE');
});

test("the list starts with the app's own licence, and tells the window no path", (t) => {
  const { docs, root } = documents(t, { files: PACKED.darwin });
  assert.deepEqual(
    docs
      .list()
      .slice(0, 2)
      .map((d) => d.id),
    ['product', 'third-party'],
  );
  assert.equal(docs.list()[0].title, 'Axiboard');
  assert.ok(!JSON.stringify(docs.list()).includes(root));
});

test('the speech models, which the app downloads and does not carry, have their credits in the app itself', (t) => {
  const { docs } = documents(t, { packaged: false });
  assert.deepEqual(
    docs.list().find((d) => d.id === 'speech-models'),
    { id: 'speech-models', title: 'Speech models', kind: 'text', available: true },
  );
  assert.match(docs.read('speech-models').text, /Parakeet Ultra\nLicense: CC-BY-4\.0/);
  const arm = documents(t, { platform: 'win32', arch: 'arm64' });
  assert.ok(
    arm.docs.list().every((d) => d.id !== 'speech-models'),
    'Windows on Arm has no dictation',
  );
});

test('there is no herdr-core in the app for Windows on Arm, so none of its documents', (t) => {
  const { docs } = documents(t, { platform: 'win32', arch: 'arm64', files: PACKED.win32.filter((f) => !HERDR.includes(f)) });
  assert.ok(docs.list().every((d) => !d.id.startsWith('herdr-core')));
  assert.ok(docs.read('herdr-core').error);
  assert.ok(docs.list().every((d) => d.available));
});

test('from the source, the documents come from the repository, and one it does not have says so', (t) => {
  const { docs } = documents(t, {
    packaged: false,
    files: ['repo/LICENSE', 'repo/node_modules/electron/dist/LICENSE'],
  });
  assert.equal(docs.read('product').text, 'text of repo/LICENSE');
  assert.equal(docs.read('electron').text, 'text of repo/node_modules/electron/dist/LICENSE');
  assert.equal(docs.list().find((d) => d.id === 'third-party').available, false);
  assert.match(docs.read('third-party').error, /not in this copy of the app/);
});

test('only the known ids are read: no path, no property of an object, nothing else', (t) => {
  const { docs } = documents(t, { files: PACKED.darwin });
  for (const id of ['../LICENSE', '/etc/passwd', 'licenses/LICENSE.txt', '__proto__', 'constructor', '', null, undefined, {}, ['product']]) {
    assert.deepEqual(docs.read(id), { error: 'There is no such document.' }, String(id));
  }
});

test("Chromium's page opens outside the app, and only that one", async (t) => {
  const opened = [];
  const { docs, root } = documents(t, {
    files: PACKED.darwin,
    openPath: async (file) => {
      opened.push(file);
      return '';
    },
  });
  assert.equal(docs.list().find((d) => d.id === 'chromium').kind, 'page');
  assert.ok(docs.read('chromium').error, 'its 19 MB of HTML are not read into the window');
  assert.deepEqual(await docs.open('chromium'), { ok: true });
  assert.deepEqual(opened, [path.join(root, 'resources/licenses/electron/LICENSES.chromium.html')]);
  for (const id of ['product', '/etc/passwd', '__proto__']) assert.ok((await docs.open(id)).error, id);
  assert.equal(opened.length, 1);
});

test('a page that is missing or cannot be opened says why', async (t) => {
  const missing = documents(t, { openPath: async () => assert.fail('nothing to open') });
  assert.match((await missing.docs.open('chromium')).error, /not in this copy of the app/);
  const failing = documents(t, { files: PACKED.darwin, openPath: async () => 'No application' });
  assert.deepEqual(await failing.docs.open('chromium'), { error: 'No application' });
});

test("the About panel shows the app's copyright", () => {
  assert.deepEqual(ABOUT, { copyright: pkg.build.copyright });
  assert.match(read('src/main/app/app-menu.ts'), /app\.setAboutPanelOptions\(\{[^}]*\.\.\.ABOUT/);
});

test('Settings and the app menu open the licences, and a phone cannot ask for them', () => {
  // React now: the form (SettingsForm.tsx), its button (behaviour.ts) and the island's facade (SettingsPanel.tsx).
  const panel = read('src/renderer/views/settings/SettingsForm.tsx');
  assert.match(panel, /<div className="settings-section-title">About &amp; licenses<\/div>/);
  assert.ok(panel.indexOf('About &amp; licenses') < panel.indexOf('<div className="settings-section-title">Support</div>'));
  assert.match(read('src/renderer/views/settings/behaviour.ts'), /#sv-licenses-btn'\)[\s\S]{0,160}c\.openLicenses\(\)/);
  assert.match(read('src/renderer/views/settings/SettingsPanel.tsx'), /openLicensesDialog: made\.licenses\.open/);
  // R24: the page's module entry as the classic tag of its bundle, its vendor tags where they were (testing/classic/pages.js).
  const page = require('../testing/classic/pages').withVendorTags(read('public/index.html'), 'index');
  assert.ok(page.includes('<script src="islands-index.js"></script>'));
  const menu = read('src/main/app/app-menu.ts');
  assert.match(menu, /label: 'Licenses…'/);
  const preload = require('../testing/preload-source').preloadSource();
  // The handlers are in ipc/app.ts, which main.js requires.
  const handlers = read('src/main/ipc/app.ts');
  assert.ok(read('src/main/app/app-ipc-wiring.ts').includes('registerApp(ipcMain, {'));
  for (const channel of ['license-documents-list', 'license-documents-read', 'license-documents-open']) {
    assert.ok(handlers.includes(`ipcMain.handle('${channel}'`), channel);
    assert.ok(preload.includes(`ipcRenderer.invoke('${channel}'`), channel);
    assert.ok(!read('remote-api.js').includes(channel), channel);
  }
  assert.ok(menu.includes("'show-licenses'") && preload.includes("'show-licenses'"));
});
