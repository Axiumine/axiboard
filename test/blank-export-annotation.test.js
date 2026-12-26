// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// testing/blank-export-annotation.cjs: the `0&&(module.exports={...})` line esbuild adds is blanked, in place, before a module compiles.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PRELOAD = path.join(__dirname, '..', 'testing', 'blank-export-annotation.cjs');

/** What Node is asked to compile for `source`, with the preload in front of it (and no other in this process: NODE_OPTIONS is empty). */
function compiled(t, source) {
  // The real path, which Node gives to the module: the temporary folder of a Mac is a link.
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-blank-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'target.cjs');
  fs.writeFileSync(file, source);
  const probe = `
    const Module = require('node:module');
    const compile = Module.prototype._compile;
    let seen = null;
    Module.prototype._compile = function (content, filename) { if (filename === process.argv[1]) seen = content; return compile.call(this, content, filename); };
    require(${JSON.stringify(PRELOAD)});
    const loaded = require(process.argv[1]);
    process.stdout.write(JSON.stringify({ seen, loaded }));`;
  const run = spawnSync(process.execPath, ['-e', probe, file], { encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '' } });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}

test('the export line esbuild adds is blanked with spaces: same length, same lines, the code before it untouched', (t) => {
  for (const annotation of ['0&&(module.exports={a,b});', '0 && (module.exports = {\n  a,\n  b\n});']) {
    const source = `var a = 1, b = 2;\nmodule.exports = { a, b };\n${annotation}\n//# sourceMappingURL=x\n`;
    const { seen, loaded } = compiled(t, source);
    assert.equal(seen.length, source.length);
    assert.equal(seen.split('\n').length, source.split('\n').length);
    assert.equal(seen.slice(0, source.indexOf('0')), source.slice(0, source.indexOf('0')));
    assert.ok(!seen.includes('&&'), seen);
    assert.ok(seen.endsWith('\n//# sourceMappingURL=x\n'));
    assert.deepEqual(loaded, { a: 1, b: 2 });
  }
});

test('a module with no such line is compiled as it is', (t) => {
  const source = 'module.exports = { ok: 0 && 1 };\n';
  const { seen } = compiled(t, source);
  assert.equal(seen, source);
});
