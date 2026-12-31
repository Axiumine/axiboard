// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Loads the ES modules of this repository that a test names by their path: the build's scripts and the editor's modules.
const { pathToFileURL } = require('node:url');
const srcPaths = require('../../testing/paths');

/** The module in the file at `file`, an absolute path. */
// eslint-disable-next-line no-unsanitized/method -- a file of this repository or of its packages, whose path the test writes: no text from outside
const importFile = (file) => import(pathToFileURL(file).href);

/** The editor's module `name` (public/editor/<name>.mjs). */
const editorModule = (name) => importFile(srcPaths.file(`public/editor/${name}.mjs`));

module.exports = { importFile, editorModule };
