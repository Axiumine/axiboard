// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// resources/bin: herdr-core, gh, glab, git-mq and TinyASR, put there by the desktop's own steps (scripts/after-pack-*.js),
// so their versions, checksums and licences are written in one place for both.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** The steps, in the order of the desktop's after-pack.js. */
export const STEPS = ['after-pack-herdr', 'after-pack-gh', 'after-pack-glab', 'after-pack-git-mq', 'after-pack-tinyasr'];

/** electron-builder's numbers for the processors (builder-util's Arch). */
const ARCH_NUMBERS = { x64: 1, arm64: 3 };

/** What the desktop's steps read of electron-builder's context, for a folder whose programs go in `<root>/resources/bin`. */
export function packContext(root, arch) {
  return { electronPlatformName: 'linux', arch: ARCH_NUMBERS[arch], appOutDir: root, packager: { appInfo: { productFilename: 'Axiboard-Server' } } };
}

// eslint-disable-next-line security/detect-non-literal-require -- the names are the pack steps listed in this file
const stepOf = (name) => require(`../../../scripts/${name}`);

/** Puts the programs in `root`. */
export async function addPrograms(root, arch, { load = stepOf, env = process.env, log = console.log } = {}) {
  const context = packContext(root, arch);
  for (const name of STEPS) await load(name).afterPack(context, { env, log });
}
