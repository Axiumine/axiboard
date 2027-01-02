// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What lsp-main.test.js and lsp-main-lifecycle.test.js share.

const srcPaths = require('../../testing/paths');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');

const { encodeMessage, MessageReader } = require(srcPaths.file('lsp/framing'));
const { SERVERS, serverForFile, serverById, commandArgs, installLine } = require(srcPaths.file('lsp/servers'));
const { createProjectServers } = require(srcPaths.file('lsp/project-servers'));
const { createLspManager, completeInitialize, answerServerRequest, settingsSection, IDLE_MS, MAX_SERVERS } = require(srcPaths.file('lsp/manager'));

// ── project servers ─────────────────────────────────────────────────

function fakeDb() {
  const rows = {
    projects: [
      { id: 'p1', root: '/work/p1' },
      { id: 'p2', root: '/work/p2' },
    ],
    folders: [
      { projectId: 'p1', path: '/code/app' },
      { projectId: 'p1', path: '/code/app/sub' },
    ],
    lsp: new Map(),
  };
  return {
    rows,
    getProject: (id) => rows.projects.find((p) => p.id === id) || null,
    listProjects: () => rows.projects,
    listProjectFolders: (id) => rows.folders.filter((f) => f.projectId === id),
    listAllProjectFolders: () => rows.folders,
    getProjectLspServers: (id) => (rows.lsp.has(id) ? JSON.parse(rows.lsp.get(id)) : null),
    setProjectLspServers: (id, v) => {
      rows.lsp.set(id, JSON.stringify(v));
    },
  };
}

// ── manager ─────────────────────────────────────────────────────────

/** A fake language server process: what the manager writes, and a way to answer. */
function fakeChild() {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.received = [];
  const reader = new MessageReader();
  child.stdin.on('data', (d) => child.received.push(...reader.push(d).map((m) => JSON.parse(m))));
  child.reply = (msg) => child.stdout.write(encodeMessage(msg));
  child.killed = [];
  child.kill = (sig = 'SIGTERM') => {
    child.killed.push(sig);
    setImmediate(() => child.emit('exit', null, sig));
    return true;
  };
  return child;
}

const tick = () => new Promise((r) => setImmediate(r));

function makeManager({ enabled = true, located = { bin: 'gopls', path: '/bin/gopls', args: [] } } = {}) {
  const children = [];
  const sent = [];
  const timers = [];
  const manager = createLspManager({
    projectServers: {
      folderOf: (f) => (f.startsWith('/code/') ? { projectId: 'p1', folder: '/code' } : null),
      isEnabled: async () => enabled,
    },
    locate: async () => located,
    send: (...args) => sent.push(args),
    log: { info() {}, warn() {} },
    dataDir: '/data',
    spawn: (file, args, opts) => {
      const c = fakeChild();
      c.file = file;
      c.args = args;
      c.opts = opts;
      children.push(c);
      return c;
    },
    env: async () => ({ PATH: '/bin' }),
    setTimer: (fn, ms) => {
      const t = { fn, ms, cleared: false };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => {
      if (t) t.cleared = true;
    },
  });
  return { manager, children, sent, timers };
}

module.exports = { encodeMessage, MessageReader, SERVERS, serverById, serverForFile, commandArgs, installLine, createProjectServers, settingsSection, answerServerRequest, IDLE_MS, MAX_SERVERS, completeInitialize, createLspManager, fakeDb, fakeChild, tick, makeManager };
