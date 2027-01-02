// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// resources/licenses: the product's licence, and the notices the build wrote in dist/licenses
// (scripts/third-party-notices.mjs). The programs have their licences beside them (scripts/after-pack-*.js), and a
// package without one of them is not made.
import fs from 'node:fs';
import path from 'node:path';

/** What the programs must have brought with them. */
const PROGRAM_LICENSES = ['resources/bin/gh.LICENSE', 'resources/bin/glab.LICENSE', 'resources/bin/git-mq.LICENSE', 'resources/bin/tinyasr.LICENSE', 'resources/licenses/herdr-core/LICENSE', 'resources/licenses/herdr-core/THIRD-PARTY-NOTICES', 'resources/licenses/node/LICENSE'];

/** The files of the build's notices a package needs. */
const NOTICES = ['THIRD-PARTY-NOTICES.txt', 'sbom.cdx.json'];

/** Writes resources/licenses of `root`, and answers the path of the build's SBOM. */
export function writeLicenses({ repo, root, distDir }) {
  const built = path.join(distDir, 'licenses');
  const missing = [...PROGRAM_LICENSES.filter((file) => !fs.existsSync(path.join(root, file))), ...NOTICES.filter((name) => !fs.existsSync(path.join(built, name))).map((name) => `dist/licenses/${name}`)];
  if (missing.length) throw new Error(`The package lacks the licences of what it carries:\n  ${missing.join('\n  ')}`);
  const licenses = path.join(root, 'resources', 'licenses');
  fs.copyFileSync(path.join(repo, 'LICENSE'), path.join(licenses, 'LICENSE.txt'));
  fs.copyFileSync(path.join(built, 'THIRD-PARTY-NOTICES.txt'), path.join(licenses, 'THIRD-PARTY-NOTICES.txt'));
  return path.join(built, 'sbom.cdx.json');
}
