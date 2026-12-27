// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The licences dialog (src/renderer/views/settings/LicensesDialog.tsx, the
// React rewrite of licenses-dialog.js), in a jsdom window of the golden
// harness: the list, the text shown as text, a page opened outside, and how
// it closes.
const test = require('node:test');
const assert = require('node:assert/strict');
const golden = require('../testing/golden');

const skip = golden.missingDeps() || false;

const DOCS = [
  { id: 'product', title: 'Axiboard', kind: 'text', available: true },
  { id: 'third-party', title: 'Third-party software', kind: 'text', available: true },
  { id: 'chromium', title: 'Chromium and FFmpeg', kind: 'page', available: true },
];

async function setup({ read = async (id) => ({ text: `text of ${id}` }), open = async () => ({ ok: true }) } = {}) {
  const shown = {};
  const env = golden.createEnv({
    api: {
      api: {
        getAppVersion: async () => '1.2.3',
        licenseDocuments: {
          list: async () => DOCS,
          read,
          open,
          onShow: (callback) => {
            shown.callback = callback;
          },
        },
      },
    },
    html: '<!doctype html><html><body><div id="settings-viewer-body"></div><button id="opener">Settings</button></body></html>',
  });
  const React = require('react');
  const { SettingsIsland } = require('../testing/page-names/views/settings/SettingsPanel.tsx');
  const view = await golden.renderReact(React.createElement(SettingsIsland), { env });
  const document = view.document;
  const opener = document.getElementById('opener');
  opener.focus();
  const one = (name) => document.querySelector(`.${name}`);
  return {
    view,
    document,
    opener,
    shown,
    one,
    window: { openLicensesDialog: () => view.run((win) => win.openLicensesDialog()) },
    items: () => [...document.querySelectorAll('.licenses-item')],
    overlays: () => document.querySelectorAll('.new-session-overlay').length,
    press: (key) => view.keydown('body', key),
  };
}

test("it lists the documents, with the app's version, and shows the first one as text", { skip }, async () => {
  const { window, one, items, view } = await setup();
  await window.openLicensesDialog();
  assert.deepEqual(
    items().map((i) => i.textContent),
    ['Axiboard', 'Third-party software', 'Chromium and FFmpeg ↗'],
  );
  assert.match(one('licenses-version').textContent, /1\.2\.3/);
  assert.equal(one('licenses-text').textContent, 'text of product');
  assert.equal(items()[0].getAttribute('aria-current'), 'true');
  await view.unmount();
});

test('a document that cannot be read says why', { skip }, async () => {
  const { window, one, items, view } = await setup({ read: async (id) => (id === 'third-party' ? { error: 'Not here' } : { text: 'x' }) });
  await window.openLicensesDialog();
  await view.click(items()[1]);
  assert.equal(one('licenses-text').textContent, 'Not here');
  assert.equal(items()[1].getAttribute('aria-current'), 'true');
  assert.equal(items()[0].getAttribute('aria-current'), 'false');
  await view.unmount();
});

test('a slow document does not replace the one picked after it', { skip }, async () => {
  const waiting = {};
  const { window, one, items, view } = await setup({
    read: (id) =>
      new Promise((resolve) => {
        waiting[id] = resolve;
      }),
  });
  await window.openLicensesDialog();
  await view.click(items()[1]);
  await view.run(() => waiting['third-party']({ text: 'Notices' }));
  await view.run(() => waiting.product({ text: 'late' }));
  assert.equal(one('licenses-text').textContent, 'Notices');
  await view.unmount();
});

test('a page opens outside the app, and the text stays unless that fails', { skip }, async () => {
  const opened = [];
  let answer = { ok: true };
  const { window, one, items, view } = await setup({
    open: async (id) => {
      opened.push(id);
      return answer;
    },
  });
  await window.openLicensesDialog();
  await view.click(items()[2]);
  assert.deepEqual(opened, ['chromium']);
  assert.equal(one('licenses-text').textContent, 'text of product');
  answer = { error: 'No application' };
  await view.click(items()[2]);
  assert.equal(one('licenses-text').textContent, 'No application');
  await view.unmount();
});

test('Escape and Close close it, and give the focus back', { skip }, async () => {
  for (const close of [({ press }) => press('Escape'), ({ one, view }) => view.click(one('licenses-close'))]) {
    const dialog = await setup();
    await dialog.window.openLicensesDialog();
    assert.equal(dialog.document.activeElement, dialog.one('licenses-close'));
    await close(dialog);
    assert.equal(dialog.overlays(), 0);
    assert.equal(dialog.document.activeElement, dialog.opener);
    // Its Escape listener went with it: another Escape opens nothing and closes nothing.
    await dialog.press('Escape');
    assert.equal(dialog.overlays(), 0);
    await dialog.view.unmount();
  }
});

test('it opens once, from the app menu too, and again after it is closed', { skip }, async () => {
  const { window, view, press, shown, overlays } = await setup();
  await Promise.all([window.openLicensesDialog(), view.run(() => shown.callback())]);
  assert.equal(overlays(), 1);
  await press('Escape');
  await view.run(() => shown.callback());
  assert.equal(overlays(), 1);
  await view.unmount();
});
