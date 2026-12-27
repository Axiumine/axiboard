// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What remote-files.test.js and remote-files-transfers.test.js share.

const srcPaths = require('../../testing/paths');
const { after } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { listFolders, listFoldersForPhone, listDrives, createFolder, saveProjectFile, readProjectFileForPhone, readProjectFileChunk, createPhoneFiles } = require(srcPaths.file('remote-files'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remote-folders-')));
for (const dir of ['beta', 'Alpha', '.hidden', 'alpha-2/inner']) fs.mkdirSync(path.join(root, dir), { recursive: true });
fs.writeFileSync(path.join(root, 'notes.txt'), 'not a folder');
fs.symlinkSync(path.join(root, 'beta'), path.join(root, 'link-to-beta'));
after(() => fs.rmSync(root, { recursive: true, force: true }));

const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remote-files-project-')));
after(() => fs.rmSync(project, { recursive: true, force: true }));
fs.mkdirSync(path.join(project, 'docs'), { recursive: true });
fs.writeFileSync(path.join(project, 'docs', 'notes.md'), '# Notes\n');
fs.writeFileSync(path.join(project, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]));
fs.writeFileSync(path.join(root, 'outside.md'), 'not in the project');
fs.symlinkSync(path.join(root, 'outside.md'), path.join(project, 'escape.md'));

module.exports = { listFolders, createFolder, saveProjectFile, readProjectFileForPhone, createPhoneFiles, listDrives, readProjectFileChunk, listFoldersForPhone, createRemoteApi, root, project };
