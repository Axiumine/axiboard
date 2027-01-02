// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A first window made up, with the socket of the second ones on a data folder of its own.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createLink } from '../../src/engine/link.ts';
import { serveWindows } from '../../src/engine/window-server.ts';
import { attachWindow } from '../../src/link/window-client.ts';
import { windowSocket } from '../../src/link/window-wire.ts';

export const until = async (is) => {
  const end = Date.now() + 5000;
  while (!is()) {
    assert.ok(Date.now() < end, 'nothing came');
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
  }
};

export function folder(t, ...under) {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axb-win-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  const dataDir = path.join(made, ...under);
  fs.mkdirSync(dataDir, { recursive: true });
  return dataDir;
}

/** A person at the first window who says yes at once, one who says nothing yet, or an interface that cannot ask. */
function personOf(person, seen) {
  if (person === 'absent') return () => null;
  return () => (ask) => {
    const question = { ...ask, withdrawn: false };
    seen.asks.push(question);
    if (person === 'yes') queueMicrotask(() => ask.answer(true));
    return () => {
      question.withdrawn = true;
    };
  };
}

export function first(t, { results = {}, handlers = {}, dataDir = folder(t), person = 'yes', waits, stopUpdate } = {}) {
  const seen = { closed: 0, asked: [], asks: [], warned: [], sinks: new Set(), alerts: new Set() };
  const note =
    (name) =>
    (_event, ...params) => {
      seen.asked.push([name, ...params]);
      return { ok: true };
    };
  const own = { 'watch-file': note('watch'), 'unwatch-file': note('unwatch'), ...handlers };
  const parts = {
    api: {
      call: async (method, params, client) => {
        seen.client = client;
        seen.asked.push([method, ...params]);
        const result = results[method] ?? { result: null };
        return typeof result === 'function' ? result() : result;
      },
      capabilities: () => ['get-projects', 'stop-session'],
      forwardsEvent: () => true,
    },
    addSink: (sink) => {
      seen.sinks.add(sink);
      return () => seen.sinks.delete(sink);
    },
    getHandler: (channel) => (own[channel] ? { kind: 'handle', fn: own[channel] } : null),
    forPhones: (_channel, args) => args,
    onClientClosed: () => {
      seen.closed += 1;
    },
    desktopName: 'box',
    log: { error: () => undefined, warn: (...data) => seen.warned.push(data) },
    choosing: (_file, run) => run(),
    ...(stopUpdate && { stopUpdate }),
  };
  const stop = serveWindows({
    dataDir,
    version: '1.2.3',
    open: (buffered) => createLink({ ...parts, buffered }),
    onAlert: (listener) => {
      seen.alerts.add(listener);
      return () => seen.alerts.delete(listener);
    },
    log: parts.log,
    asker: personOf(person, seen),
    ...(waits && { waits }),
  });
  t.after(stop);
  const emit = (channel, ...args) => {
    for (const sink of seen.sinks) sink(channel, args);
  };
  return { dataDir, seen, emit, stop };
}

/** A second window of version 1.2.3 unless another is given; `codes` gets what it is told to say yes to. */
export const attach = (dataDir, version = '1.2.3', codes = []) => attachWindow(dataDir, version, (code) => codes.push(code));

/** Any program of the user at the socket, which writes what it likes. */
export function knock(dataDir, text) {
  const socket = net.connect(windowSocket(dataDir));
  const got = [];
  socket.setEncoding('utf8');
  socket.on('data', (chunk) => got.push(chunk));
  socket.on('error', () => undefined);
  const closed = new Promise((resolve) => {
    socket.once('close', resolve);
  });
  if (text) socket.write(text);
  return { socket, closed, heard: () => got.join('') };
}
