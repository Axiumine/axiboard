// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What opencode-launch-first-turn.test.js and opencode-launch-first-turn-deadline.test.js share.

const { prepareOpencodeLaunch } = require('./opencode-launch-rig');

// --- 9. What the app does meanwhile ---

/** A file system with only what prepareOpencodeLaunch touches. */
function fakeFiles(files = {}) {
  const writes = [];
  return {
    files,
    writes,
    readFileSync(file) {
      if (!(file in files)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return files[file];
    },
    writeFileSync(file, text, options) {
      if (options?.flag === 'wx' && file in files) throw Object.assign(new Error('EEXIST'), { code: 'EEXIST' });
      writes.push([file, options?.mode]);
      files[file] = text;
    },
  };
}

function fakeTimers() {
  let now = 0;
  const pending = new Set();
  const flush = async () => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  return {
    now: () => now,
    setTimeout(fn, ms) {
      const timer = { at: now + ms, fn };
      pending.add(timer);
      return timer;
    },
    clearTimeout(timer) {
      pending.delete(timer);
    },
    /** Let what can run now run, then move the clock on, running every timer due on the way, in order. */
    async advance(ms) {
      await flush();
      const end = now + ms;
      for (;;) {
        const [next] = [...pending].filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at);
        if (!next) break;
        pending.delete(next);
        now = next.at;
        next.fn();
        await flush();
      }
      now = end;
      await flush();
    },
    flush,
  };
}

/** What connect(stateHome) gives prepareOpencodeLaunch, recording each step in `steps`. */
function fakeLink(steps, { support = 'yes', discovered = true, isReady = true, created = true, put = true, slow = {}, chosen = ({ model, variant }) => ({ ok: true, model: model ?? 'p/default', variant }), now = 'idle', modelSet = true, graph = async () => 'added' } = {}) {
  const later = async (what) => {
    if (slow[what]) await slow[what]();
  };
  return {
    service: {
      async discover() {
        steps.push('discover');
        return discovered ? { ok: true, id: 'svc' } : { ok: false, reason: 'missing' };
      },
      async supportsClientMcp() {
        steps.push('route');
        return support;
      },
    },
    sessions: {
      async create(input) {
        steps.push(['POST', input]);
        await later('create');
        return created ? { ok: true } : { ok: false, error: 'refused' };
      },
      async setInstructions(id, folder, text) {
        steps.push(['PUT', id, folder, text]);
        await later('put');
        return put ? { ok: true } : { ok: false, error: 'refused' };
      },
      async choose(input) {
        const asked = { ...input };
        delete asked.waitMs;
        delete asked.signal;
        steps.push(['choose', asked]);
        return chosen(input);
      },
      async state(id, folder) {
        steps.push(['state', id, folder]);
        await later('state');
        return now;
      },
      async setModel(id, folder, choice) {
        steps.push(['model', id, folder, choice]);
        return modelSet ? { ok: true } : { ok: false, error: 'not set' };
      },
    },
    attach(folder) {
      steps.push(['attach', folder]);
      return `${folder}-real`;
    },
    async ready(folder) {
      steps.push(['ready?', folder]);
      await later('ready');
      return isReady;
    },
    instructions: (folder) => `Instructions for ${folder}`,
    tooOld() {
      steps.push('too old');
    },
    // The code graph's server for the folder (opencode-graph.js ensure), or null when the folder must not be named.
    graph(folder) {
      steps.push(['graph', folder]);
      return graph(folder);
    },
  };
}

const LAUNCH_FOLDER = '/Users/demo/data/opencode-launch/abc';
const STATE = `${LAUNCH_FOLDER}/state`;

function prepare({ files = { [STATE]: '/Users/demo/.local/state\nrecent\n' }, link = {}, input = {}, timers = fakeTimers() } = {}) {
  const steps = [];
  const fsFake = fakeFiles(files);
  // When each file was written, on the fake clock.
  const writtenAt = [];
  const write = fsFake.writeFileSync;
  fsFake.writeFileSync = (...args) => {
    writtenAt.push(timers.now());
    return write(...args);
  };
  const connected = [];
  const result = prepareOpencodeLaunch(
    {
      launchFolder: LAUNCH_FOLDER,
      openCodeId: 'ses_a',
      directory: '/Users/demo/app',
      isNew: true,
      tools: true,
      deadlineMs: 2500,
      ...input,
    },
    {
      fs: fsFake,
      timers,
      realpath: (folder) => `${folder}-real`,
      connect(stateHome) {
        connected.push(stateHome);
        steps.push('connect');
        return fakeLink(steps, link);
      },
    },
  );
  return { result, steps, fs: fsFake, timers, connected, writtenAt };
}

module.exports = { fakeTimers, fakeLink, LAUNCH_FOLDER, STATE, prepare };
