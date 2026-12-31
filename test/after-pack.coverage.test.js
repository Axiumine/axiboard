// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/after-pack.js: electron-builder's afterPack hook runs its
// steps one after the other, with the build's context.
const test = require('node:test');
const assert = require('node:assert/strict');

const stepPaths = ['herdr', 'gh', 'glab', 'git-mq', 'speech', 'core-ml', 'tinyasr', 'screen', 'licenses'].map((name) => require.resolve(`../scripts/after-pack-${name}`));
const hookPath = require.resolve('../scripts/after-pack.js');

test("the hook runs herdr, gh, glab, git-mq, the dictation library, the program for Core ML models, TinyASR, the program that sees a Mac's screen, then the licences, each with the same context", async () => {
  const saved = new Map([...stepPaths, hookPath].map((p) => [p, require.cache[p]]));
  const calls = [];
  try {
    for (const [i, p] of stepPaths.entries()) {
      const name = ['herdr', 'gh', 'glab', 'git-mq', 'speech', 'core-ml', 'tinyasr', 'screen', 'licenses'][i];
      require.cache[p] = {
        id: p,
        filename: p,
        loaded: true,
        children: [],
        paths: [],
        exports: {
          afterPack: async (context) => {
            calls.push([name, 'start', context]);
            await new Promise((resolve) => setImmediate(resolve));
            calls.push([name, 'end', context]);
          },
        },
      };
    }
    delete require.cache[hookPath];
    const afterPack = require(hookPath);
    assert.equal(afterPack.default, afterPack);
    const context = { appOutDir: 'out' };
    await afterPack(context);
    assert.deepEqual(
      calls.map(([name, phase]) => `${name}:${phase}`),
      ['herdr:start', 'herdr:end', 'gh:start', 'gh:end', 'glab:start', 'glab:end', 'git-mq:start', 'git-mq:end', 'speech:start', 'speech:end', 'core-ml:start', 'core-ml:end', 'tinyasr:start', 'tinyasr:end', 'screen:start', 'screen:end', 'licenses:start', 'licenses:end'],
    );
    assert.ok(calls.every(([, , seen]) => seen === context));
  } finally {
    for (const [p, entry] of saved) {
      if (entry) require.cache[p] = entry;
      else delete require.cache[p];
    }
  }
});

test('a step that fails stops the hook before the next one', async () => {
  const saved = new Map([...stepPaths, hookPath].map((p) => [p, require.cache[p]]));
  const ran = [];
  try {
    for (const [i, p] of stepPaths.entries()) {
      const name = ['herdr', 'gh', 'glab', 'git-mq', 'speech', 'core-ml', 'tinyasr', 'screen', 'licenses'][i];
      require.cache[p] = {
        id: p,
        filename: p,
        loaded: true,
        children: [],
        paths: [],
        exports: {
          afterPack: async () => {
            ran.push(name);
            if (name === 'gh') throw new Error('no gh');
          },
        },
      };
    }
    delete require.cache[hookPath];
    await assert.rejects(require(hookPath)({}), /no gh/);
    assert.deepEqual(ran, ['herdr', 'gh']);
  } finally {
    for (const [p, entry] of saved) {
      if (entry) require.cache[p] = entry;
      else delete require.cache[p];
    }
  }
});
