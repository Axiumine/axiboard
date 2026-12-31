// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A proof of the red with real git in a throwaway repository and a made-up shell: `runner` is given each worktree and
// answers what the command did there.
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../../testing/paths');

const { readBranch } = require(paths.file('src/main/checks/branch-read.ts'));
const { runGit } = require(paths.file('src/main/factory/git-run.ts'));

/** `answer(tree, run)` says { code, stdout, stderr, timedOut, cancelled, silent }; silent prints nothing, not even the mark. */
function proofDeps(answer, { env = {} } = {}) {
  const ran = [];
  const deps = {
    git: runGit,
    run: async (spec) => {
      const script = spec.args[1];
      const mark = /axiboard-output-[0-9a-f-]+/.exec(script)[0];
      const command = script.slice(script.lastIndexOf('>&2; ') + 5);
      ran.push({ command, cwd: spec.cwd, spec });
      const { code = 0, stdout = '', stderr = '', timedOut = false, cancelled = false, silent = false } = (await answer(spec.cwd, { index: ran.length, spec, command })) ?? {};
      const banner = silent ? '' : `welcome\n${mark}\n`;
      return { code, stdout: banner + stdout, stderr: banner + stderr, timedOut, cancelled };
    },
    context: async () => ({ launch: { shell: '/bin/sh' }, env }),
  };
  return { deps, ran };
}

const read = (root) => readBranch(root);
const textAt = (tree, name) => {
  try {
    return fs.readFileSync(path.join(tree, name), 'utf8');
  } catch {
    return null;
  }
};

module.exports = { proofDeps, read, textAt };
