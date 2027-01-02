// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the files of docker/ must say for the image: a login shell, which every session runs, finds what the image's PATH
// adds, tmux passes on what the program copies and its window title, and a program that was killed leaves a terminal
// where Enter works.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

test('tmux gives your terminal the title of the program, with its number of sessions that wait', () => {
  assert.match(read('tmux.conf'), /^set -g set-titles on$/m);
  assert.match(read('tmux.conf'), /^set -g set-titles-string '#T'$/m);
});

test('a web address stays a link through tmux: the program sends it, and tmux passes it on', () => {
  assert.match(read('tmux.conf'), /^set-environment -g FORCE_HYPERLINK 1$/m);
  assert.match(read('tmux.conf'), /^set -as terminal-features ",\*:hyperlinks"$/m);
});

test('after a program that was killed, the terminal is given back before Enter is waited for', (context) => {
  const bin = mkdtempSync(path.join(os.tmpdir(), 'axiboard-run-'));
  context.after(() => rmSync(bin, { recursive: true, force: true }));
  // Stand-ins: a program that ends as one killed does, and a stty that says what it was asked.
  const stub = (name, script) => {
    writeFileSync(path.join(bin, name), `#!/bin/sh\n${script}\n`);
    chmodSync(path.join(bin, name), 0o755);
  };
  stub('axiboard-server', 'exit 137');
  stub('stty', 'echo "stty $*"');
  const run = fileURLToPath(new URL('../../docker/run.sh', import.meta.url));
  const said = execFileSync('/bin/sh', [run], { encoding: 'utf8', input: '\n', env: { PATH: `${bin}:/usr/bin:/bin` } });
  assert.match(said, /^stty sane\n/);
  // The screen before the program's, the mouse let go, the cursor back; then what happened, to be read there.
  for (const back of ['[?1047l', '[?1000l', '[?1006l', '[?25h']) assert.ok(said.indexOf(`\u001b${back}`) >= 0 && said.indexOf(`\u001b${back}`) < said.indexOf('ended with status 137'), back);
  // 1049 would put the cursor back over what a program that left by itself had written.
  assert.ok(!said.includes('[?1049'));
});

test('the program is told the key that the tmux of the image keeps for itself, which cannot be its prefix', (context) => {
  const bin = mkdtempSync(path.join(os.tmpdir(), 'axiboard-key-'));
  context.after(() => rmSync(bin, { recursive: true, force: true }));
  writeFileSync(path.join(bin, 'axiboard-server'), `#!/bin/sh\nprintf %s "$AXIBOARD_IMAGE_KEY"\n`);
  chmodSync(path.join(bin, 'axiboard-server'), 0o755);
  const run = fileURLToPath(new URL('../../docker/run.sh', import.meta.url));
  const said = execFileSync('/bin/sh', [run], { encoding: 'utf8', env: { PATH: `${bin}:/usr/bin:/bin` } });
  // As tmux writes it in its file, with the backslash doubled.
  const held = /^set -g prefix C-(\S+)$/m.exec(read('tmux.conf'))?.[1]?.replace('\\\\', '\\');
  assert.equal(said, `ctrl+${held}`);
});
