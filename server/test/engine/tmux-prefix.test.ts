// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The prefix of the tmux around the program, asked of tmux itself, with a stand-in for it.
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { tmuxPrefix } from '../../src/engine/tmux-prefix';

const IN_TMUX = { TMUX: '/tmp/tmux-1000/default,1,0', PATH: '/usr/bin:/bin' };

/** A `tmux` that says `answer` to show-options, or ends as `script` says. */
function standIn(context: TestContext, script: string): string {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'axiboard-tmux-'));
  context.after(() => rmSync(folder, { recursive: true, force: true }));
  const program = path.join(folder, 'tmux');
  writeFileSync(program, `#!/bin/sh\n${script}\n`);
  chmodSync(program, 0o755);
  return program;
}

const saying = (context: TestContext, answer: string): string => standIn(context, `[ "$*" = "show-options -gv prefix" ] && cat <<'SAID'\n${answer}\nSAID`);

test('the key tmux says is named as the program names it', async (context) => {
  for (const [said, key] of [
    ['C-b', 'ctrl+b'],
    ['C-\\', 'ctrl+\\'],
    ['C-\\\\', 'ctrl+\\'],
    ['C-]', 'ctrl+]'],
    ['M-A', 'alt+a'],
    ['C-Space', null],
    ['None', null],
  ] as const) {
    assert.equal(await tmuxPrefix(IN_TMUX, saying(context, said)), key, said);
  }
});

test('the tmux that is asked is the one on the PATH', async (context) => {
  const folder = path.dirname(saying(context, 'C-a'));
  assert.equal(await tmuxPrefix({ ...IN_TMUX, PATH: `${folder}:${IN_TMUX.PATH}` }), 'ctrl+a');
});

test('outside tmux it is not asked, and a tmux that fails says nothing', async (context) => {
  assert.equal(await tmuxPrefix({}, '/nowhere/tmux'), null);
  assert.equal(await tmuxPrefix(IN_TMUX, standIn(context, 'echo C-b; exit 1')), null);
  assert.equal(await tmuxPrefix(IN_TMUX, '/nowhere/tmux'), null);
});
