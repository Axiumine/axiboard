// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the files of docker/ must say for the image: a login shell, which every session runs, finds what the image's PATH
// adds, and tmux passes on what the program copies.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const read = (file) => readFileSync(new URL(`../../docker/${file}`, import.meta.url), 'utf8');

/** The PATH of a login shell of a user who is not root, as /etc/profile of Debian sets it. */
const LOGIN_PATH = '/usr/local/bin:/usr/bin:/bin:/usr/local/games:/usr/games';

test('every folder that the image adds to PATH is in the PATH of a login shell too', () => {
  const dockerfile = read('Dockerfile');
  const added = /PATH=(\S+)/.exec(dockerfile)?.[1]?.split(':') ?? [];
  const own = added.filter((folder) => folder.startsWith('/home/'));
  assert.ok(own.includes('/home/axiboard/.opencode/bin'), 'the folder of the OpenCode installer');
  assert.match(dockerfile, /^COPY --from=docker --chmod=644 profile\.sh \/etc\/profile\.d\/axiboard\.sh$/m);
  const profile = fileURLToPath(new URL('../../docker/profile.sh', import.meta.url));
  const path = execFileSync('/bin/sh', ['-c', '. "$1"; printf %s "$PATH"', 'sh', profile], { encoding: 'utf8', env: { PATH: LOGIN_PATH } });
  assert.equal(path, [...own, LOGIN_PATH].join(':'));
});

test('tmux passes on to the terminal what the program copies', () => {
  assert.match(read('tmux.conf'), /^set -g allow-passthrough on$/m);
});
