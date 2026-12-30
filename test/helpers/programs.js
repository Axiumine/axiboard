// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The programs of the computer the tests run, found through PATH as the app and the hooks find them. What the lint rule
// about PATH asks is answered here, once for each way of starting one; every test says its own arguments and options.
const { execFileSync, spawnSync } = require('node:child_process');

/** git, which stops the test when it fails: what execFileSync gives. */
// eslint-disable-next-line sonarjs/no-os-command-from-path -- the git of the computer the tests run on, as every hook of this repository
const gitSync = (args, options) => execFileSync('git', args, options);

/** git, whose exit status the test reads: what spawnSync gives. */
// eslint-disable-next-line sonarjs/no-os-command-from-path -- the git of the computer the tests run on, as every hook of this repository
const gitSpawn = (args, options) => spawnSync('git', args, options);

/** Whether this computer has a git that starts. */
const hasGit = () => gitSpawn(['--version'], { encoding: 'utf8' }).status === 0;

/** The system's tar, which packs the archives a test hands to the code that unpacks them. */
// eslint-disable-next-line sonarjs/no-os-command-from-path -- the tar of the computer the tests run on
const tar = (args, options) => execFileSync('tar', args, options);

/** The system's ps and pgrep, with which a test looks for what a program left running. */
// eslint-disable-next-line sonarjs/no-os-command-from-path -- the ps of the computer the tests run on
const ps = (args, options) => spawnSync('ps', args, options);
// eslint-disable-next-line sonarjs/no-os-command-from-path -- the pgrep of the computer the tests run on
const pgrep = (args, options) => spawnSync('pgrep', args, options);

module.exports = { gitSync, gitSpawn, hasGit, tar, ps, pgrep };
