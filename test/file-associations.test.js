// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard is offered for Markdown files ("Open with" in Finder, Explorer and
// the Linux file managers) and never takes them over: the user's default app
// for .md stays as it was.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const build = JSON.parse(fs.readFileSync(path.join(srcPaths.ROOT, 'package.json'), 'utf8')).build;

test('Markdown files are offered, never taken over', () => {
  // electron-builder's own associations would make Axiboard the default on Windows and miss the content type on macOS.
  assert.equal(build.fileAssociations, undefined);

  const [docType] = build.mac.extendInfo.CFBundleDocumentTypes;
  assert.equal(docType.LSHandlerRank, 'Alternate');
  assert.equal(docType.CFBundleTypeRole, 'Editor');
  assert.ok(docType.LSItemContentTypes.includes('net.daringfireball.markdown'));
  const [imported] = build.mac.extendInfo.UTImportedTypeDeclarations;
  assert.equal(imported.UTTypeIdentifier, 'net.daringfireball.markdown');
  assert.deepEqual(imported.UTTypeTagSpecification['public.filename-extension'], ['md', 'markdown']);

  assert.ok(build.linux.mimeTypes.includes('text/markdown'));

  const nsis = fs.readFileSync(path.join(srcPaths.ROOT, 'build', 'installer.nsh'), 'utf8');
  assert.match(nsis, /\.md\\OpenWithProgids" "Axiboard\.md"/);
  assert.match(nsis, /\.markdown\\OpenWithProgids" "Axiboard\.md"/);
  // The default value of .md (which app opens it) is never written.
  assert.doesNotMatch(nsis, /Classes\\\.md" ""/);
  assert.doesNotMatch(nsis, /Classes\\\.markdown" ""/);
  // What the install adds, the uninstall takes away.
  assert.match(nsis, /DeleteRegValue SHELL_CONTEXT "Software\\Classes\\\.md\\OpenWithProgids" "Axiboard\.md"/);
  // The key of the program goes too, once nothing is left in it.
  assert.match(nsis, /DeleteRegKey \/ifempty SHELL_CONTEXT "Software\\Classes\\Applications\\\$\{APP_EXECUTABLE_FILENAME\}"/);
});
