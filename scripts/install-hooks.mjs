#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// npm install: the repository's hooks are the ones in .githooks (pre-commit, commit-msg, pre-push).
// Outside a git clone (a package, an archive) there is nothing to set.
import { execFileSync } from 'node:child_process';

try {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the developer's own git
  execFileSync('git', ['rev-parse', '--git-dir'], { stdio: 'ignore' });
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the developer's own git
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { stdio: 'ignore' });
} catch {
  // not a git clone
}
