// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two packages of a packed folder: the archive that install-server.sh installs in the home folder, and the deb that
// installs it in /opt/Axiboard-Server, beside the desktop's own package and with none of its files.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Debian's names of the processors. */
export const DEB_ARCH = { x64: 'amd64', arm64: 'arm64' };

const MAINTAINER = 'vivi7 <vivi7@users.noreply.github.com>';

export const archiveName = (version, arch) => `Axiboard-Server-${version}-linux-${arch}`;
export const debName = (version, arch) => `axiboard-server_${version}_${DEB_ARCH[arch]}.deb`;

/** Writes `<file>.sha256` as sha256sum writes it. */
export function writeChecksum(file) {
  const sum = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  fs.writeFileSync(`${file}.sha256`, `${sum}  ${path.basename(file)}\n`);
  return `${file}.sha256`;
}

/** `<root>.tar.gz`, with the folder `root` in it, owned by nobody in particular, and its checksum. */
export function buildArchive(root, outDir, run = execFileSync) {
  const file = path.join(outDir, `${path.basename(root)}.tar.gz`);
  run('tar', ['-czf', file, '--owner=0', '--group=0', '--numeric-owner', '--sort=name', '-C', path.dirname(root), path.basename(root)], { stdio: 'inherit' });
  return [file, writeChecksum(file)];
}

/** DEBIAN/control. A test version (1.4.2-test.1) sorts before the real one (1.4.2~test.1). */
export function debControl({ version, arch, kib }) {
  return [
    'Package: axiboard-server',
    `Version: ${version.replace('-', '~')}`,
    `Architecture: ${DEB_ARCH[arch]}`,
    `Maintainer: ${MAINTAINER}`,
    `Installed-Size: ${kib}`,
    'Depends: libc6 (>= 2.34), libstdc++6, libatomic1, git, procps',
    'Recommends: openssh-client',
    'Section: devel',
    'Priority: optional',
    'Homepage: https://github.com/Axiumine/axiboard',
    'Description: Axiboard in a terminal, for a Linux server',
    ' Runs and manages coding-agent sessions (Claude Code, Codex, OpenCode) across',
    ' projects, over SSH, with no graphical interface. Start it with axiboard-server.',
    '',
  ].join('\n');
}

/** The KiB of the files under `dir`. */
function sizeOf(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).reduce((total, entry) => {
    const full = path.join(dir, entry.name);
    return total + (entry.isDirectory() ? sizeOf(full) : Math.ceil(fs.lstatSync(full).size / 1024));
  }, 0);
}

/** Whether its owner may run a file of this mode: the 1 of its 100s, in octal. */
const isProgram = (mode) => Math.floor(mode / 0o100) % 2 === 1;

/** Folders 755, files 644 or 755, whatever the umask of who builds. */
function fixModes(dir) {
  // eslint-disable-next-line sonarjs/file-permissions -- a folder of the deb is read by every user, and written by root alone
  fs.chmodSync(dir, 0o755);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) fixModes(full);
    else if (entry.isFile()) fs.chmodSync(full, isProgram(fs.statSync(full).mode) ? 0o755 : 0o644);
  }
}

const COPYRIGHT = `Axiboard Server
Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
License: GPL-3.0-only

The licence and the notices of what the package carries are in
/opt/Axiboard-Server/resources/licenses.
`;

/**
 * The tree of the deb: /opt/Axiboard-Server, the link in /usr/bin and the copyright file. Its paths name no version: a
 * new package puts its Node and agent-guard.js where the sessions still open look for them (install-server.sh keeps
 * links for that).
 */
function debTree(root, tree) {
  const app = path.join(tree, 'opt', 'Axiboard-Server');
  fs.cpSync(root, app, { recursive: true, verbatimSymlinks: true });
  fs.writeFileSync(path.join(app, 'install-kind'), 'deb\n');
  const doc = path.join(tree, 'usr', 'share', 'doc', 'axiboard-server');
  fs.mkdirSync(doc, { recursive: true });
  fs.writeFileSync(path.join(doc, 'copyright'), COPYRIGHT);
  fs.mkdirSync(path.join(tree, 'usr', 'bin'), { recursive: true });
  fs.symlinkSync('/opt/Axiboard-Server/bin/axiboard-server', path.join(tree, 'usr', 'bin', 'axiboard-server'));
}

/** The deb of the folder `root`. */
export function buildDeb({ root, version, arch, outDir, run = execFileSync }) {
  const tree = fs.mkdtempSync(path.join(outDir, '.deb-'));
  try {
    debTree(root, tree);
    fs.mkdirSync(path.join(tree, 'DEBIAN'));
    fs.writeFileSync(path.join(tree, 'DEBIAN', 'control'), debControl({ version, arch, kib: sizeOf(tree) }));
    fixModes(tree);
    const file = path.join(outDir, debName(version, arch));
    run('dpkg-deb', ['--root-owner-group', '-Zxz', '--build', tree, file], { stdio: 'inherit' });
    return file;
  } finally {
    fs.rmSync(tree, { recursive: true, force: true });
  }
}
