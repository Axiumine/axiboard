// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What session-exit-reopened.test.js and session-exit-reopened-close.test.js share.

const assert = require('node:assert/strict');

const { inApp } = require('./session-tools-world');

/** What the tests look at. Like them, it runs under Electron and uses only `world`, `assert` and Node. */
function createChecks(world) {
  const { fs, path, plain } = world;
  const checks = {
    /** The events on these channels, as [channel, ...args]. */
    events: (app, channels) => plain(app.events.filter(([channel]) => channels.includes(channel)).map(([channel, args]) => [channel, ...args])),
    /** The arguments of every exit event, with null for a missing signal. */
    exits: (app) => checks.events(app, ['process-exited']).map(([, ...args]) => args),
    lockOf: (session) => `${session.mcpServer.port}.lock`,

    /** Open a session, with an IDE server if it is Claude's: { id, session, pty, cli, ide, tools }. */
    async open(app, id, options) {
      const cli = await app.cli(id, options);
      const session = app.sessionOf(id);
      return { id, session, pty: session.pty, cli, ide: session.mcpServer, tools: session.tools };
    },

    /** A session that was opened again still has everything. Returns nothing until its own exit. */
    async isOpen(app, { id, session, cli, ide }, label) {
      assert.equal(app.sessionOf(id) === session && !session.exited, true, `${label}: it is in the list`);
      assert.deepEqual(
        checks.exits(app).filter(([exited]) => exited === id),
        [],
        `${label}: no exit was sent for it`,
      );
      if (session.runtime === 'claude') {
        assert.equal(session.mcpServer === ide && world.locks().includes(checks.lockOf(session)), true, `${label}: its lock file is there`);
        assert.equal(await world.knock(ide.port), 'open', `${label}: its IDE server runs`);
      }
      if (session.tools) {
        assert.equal(world.hashOf(id), session.tools.tokenHash, label);
        if (session.runtime === 'claude') assert.ok(world.files().includes(`${session.tools.launchId}.json`), `${label}: its file is there`);
        assert.deepEqual(
          (await world.use(cli, 'list_projects')).map((project) => project.id),
          ['p1'],
          `${label}: its tools answer`,
        );
        const [own] = await world.use(cli, 'list_sessions');
        assert.deepEqual([own.sessionId, ['exited', 'closed'].includes(own.state)], [id, false], label);
      }
    },

    /** A process is over, and everything of its own went with it, whoever has its id. */
    async isOver(app, { session, ide, tools }, label) {
      assert.equal(session.exited, true, label);
      assert.equal([...app.activeSessions.values()].includes(session), false, `${label}: it left the list`);
      if (ide) {
        // The IDE bridge closes the server when it is told: its lock file goes a moment later.
        await world.until(() => !world.locks().includes(`${ide.port}.lock`), 'its lock file goes').catch(() => {});
        assert.equal(world.locks().includes(`${ide.port}.lock`), false, `${label}: its lock file is gone`);
        assert.equal(await world.knock(ide.port), 'ECONNREFUSED', `${label}: its IDE server is closed`);
      }
      if (tools?.launchId) assert.equal(world.files().includes(`${tools.launchId}.json`), false, label);
    },

    /** A process ends, and the app hears of it. */
    async end(app, { session, pty }) {
      if (pty.address) await app.endTerminal(pty.address);
      else pty.exit({ exitCode: 0, signal: 1 });
      await world.until(() => session.exited, 'the exit arrives');
    },

    /** A session that was opened again ends too: once, with nothing left. */
    async endsOnce(app, opened, label) {
      app.events.length = 0;
      assert.deepEqual(plain(await app.handlers['stop-session'](null, opened.id)), { ok: true }, `${label}: it can be stopped`);
      if (!opened.pty.address) await checks.end(app, opened);
      await world.until(() => opened.session.exited, 'the exit arrives');
      assert.deepEqual(checks.exits(app), [[opened.id, 0, 1, true]], label);
      await checks.isOver(app, opened, label);
      assert.equal(app.activeSessions.has(opened.id), false, label);
      assert.equal(world.hashOf(opened.id), null, label);
    },

    /** Nothing is left of any session (the IDE bridge closes a server a moment after it is told). */
    async nothingLeft(app, label) {
      assert.deepEqual([[...app.activeSessions.keys()], world.files(), world.hashes(), await world.settledLocks([])], [[], [], 0, []], label);
      assert.deepEqual(app.errors, [], label);
      world.terminals.length = 0;
    },

    /** Codex records its session, with the tag of its launch: its real id is known. */
    detectCodex(app, id, realId) {
      const file = path.join(world.at(`rollout-2025-01-01T00-00-00-${realId}.jsonl`));
      const payload = { id: realId, originator: app.sessionOf(id).pendingLaunch.tag, cwd: world.folders.app, timestamp: new Date().toISOString() };
      fs.writeFileSync(file, `${JSON.stringify({ type: 'session_meta', payload })}\n`);
      app.context.resolvePendingLaunches([file], 'codex');
      assert.equal(app.activeSessions.has(realId) && !app.activeSessions.has(id), true, `${id} → ${realId}`);
      return realId;
    },

    /** OpenCode records its session, under the id it was started on. Its database is the only fake part. */
    detectOpencode(app, id) {
      const { tag } = app.sessionOf(id).pendingLaunch;
      const { getHarness } = app.context;
      app.context.getHarness = (harnessId) => ({ ...getHarness(harnessId), ...(harnessId === 'opencode' && { readLaunchSignals: (sessionId) => ({ sessionId }) }) });
      app.context.resolvePendingLaunches([tag], 'opencode');
      app.context.getHarness = getHarness;
      assert.equal(app.activeSessions.has(tag) && !app.activeSessions.has(id), true, `${id} → ${tag}`);
      return tag;
    },
  };
  return checks;
}

const inExitApp = (name, scenario) => inApp(name, `(world) => (${scenario})(world, (${createChecks})(world))`);

/** The same scenario with each engine: ENGINE in its code is the engine's name. */
function withEachEngine(name, scenario) {
  for (const engine of ['inside', 'hc']) inExitApp(`${name} (${engine})`, String(scenario).replaceAll('ENGINE', engine));
}

module.exports = { inExitApp, withEachEngine, createChecks };
