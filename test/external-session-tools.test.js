// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session that an app outside Axiboard asked for starts without Axiboard's
// own tools (app/session-tools-server.ts), when it is new and when it goes on.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const srcPaths = require('../testing/paths');

const { SessionToolsServer } = require(srcPaths.file('src/main/app/session-tools-server'));

function make(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'external-session-tools-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const issued = [];
  const rows = { resumed: { launchedBy: 'client:c1' }, child: { launchedBy: 'lead' } };
  const server = new SessionToolsServer({
    db: { getMeta: (id) => rows[id] ?? null },
    log: { error: assert.fail },
    server: { url: () => 'http://127.0.0.1:47000/mcp' },
    settingsFor: () => ({ agentSessions: true }),
    tokens: {
      issue: (id) => {
        issued.push(id);
        return 'a'.repeat(43);
      },
    },
    mcpDir: () => path.join(dir, 'mcp'),
  });
  return { issued, give: (id, launch) => server.giveTools(id, { harnessId: 'claude', projectPath: '/p', graph: {}, ...(launch ? { launch } : {}) }) };
}

test("an app's session gets no tools and no token, the others do", (t) => {
  const { issued, give } = make(t);
  assert.equal(give('new', { launchedBy: 'client:c1' }), null);
  assert.equal(give('resumed'), null);
  assert.deepEqual(issued, []);
  assert.ok(give('child', { launchedBy: 'lead' }).options);
  assert.ok(give('mine').options);
  assert.deepEqual(issued, ['child', 'mine']);
});
