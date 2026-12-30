// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Language servers section of a project's Settings tab
// (renderProjectLanguageServers) against goldens captured from its
// innerHTML version: the list, the "off for the whole app" note and its
// button, an error, "Detect again", a switch that fails, the copy button.
// Goldens: testing/golden/d2d/__goldens__/lsp-*.json.
// Run: npx vitest run src/renderer/views/project-env/project-lsp-settings.golden.test.tsx
/// <reference types="node" />
import { afterEach, expect, test } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import { renderProjectLanguageServers } from './project-lsp-settings';
import type { ServerRow } from './project-lsp-settings';
import { instance, must } from '../../../../testing/must';

const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js') as {
  normalizeHtml(node: Node, opts?: Record<string, unknown>): string;
  matchGolden(name: string, value: unknown, opts?: { dir?: string }): void;
};
const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/d2d/__goldens__');

const row = (over: Partial<ServerRow> = {}): ServerRow => ({
  id: 'go',
  label: 'Go',
  languages: ['go'],
  enabled: false,
  found: null,
  installed: false,
  command: 'gopls',
  install: 'go install example.test/gopls@latest',
  runsProjectCode: true,
  weight: 'medium',
  ...over,
});
const ROWS: ServerRow[] = [
  row({ id: 'go', found: { extensions: { '.go': 3, '.mod': 1 } }, enabled: true, installed: true, path: '/usr/bin/gopls' }),
  row({ id: 'ts', label: 'Type<Script>', languages: ['typescript', 'javascript'], command: 'tsls', enabled: true, installed: false, runsProjectCode: false, weight: 'heavy' }),
  row({ id: 'rust', label: 'Rust', languages: ['rust'], command: 'rust-analyzer', weight: 'heavy' }),
  row({ id: 'py', label: 'Python', languages: ['python'], command: 'pyright', runsProjectCode: false, installed: true, path: '/opt/py' }),
];

const tick = async (n = 4) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

interface Opts {
  on?: boolean;
  rows?: ServerRow[] | { error?: string } | Error;
  detect?: ServerRow[] | Error;
  toggle?: { error?: string } | null;
}

function setup(opts: Opts = {}) {
  const calls: unknown[][] = [];
  const api = {
    lspProjectServers: (id: string) => {
      calls.push(['lspProjectServers', id]);
      if (opts.rows instanceof Error) return Promise.reject(opts.rows);
      return Promise.resolve(opts.rows ?? ROWS);
    },
    lspDetect: (id: string) => {
      calls.push(['lspDetect', id]);
      if (opts.detect instanceof Error) return Promise.reject(opts.detect);
      return Promise.resolve(opts.detect ?? ROWS.slice(2));
    },
    setProjectLspServer: (id: string, server: string, on: boolean) => {
      calls.push(['setProjectLspServer', id, server, on]);
      return Promise.resolve(opts.toggle ?? null);
    },
    writeClipboard: (text: string) => {
      calls.push(['writeClipboard', text]);
    },
    getLanguageServers: () => {
      calls.push(['getLanguageServers']);
      return Promise.resolve(opts.on ?? true);
    },
    setLanguageServers: (on: boolean) => {
      calls.push(['setLanguageServers', on]);
      return Promise.resolve();
    },
  };
  Object.assign(window, { api });
  window.alert = (msg?: unknown) => {
    calls.push(['alert', msg]);
  };
  document.body.innerHTML = '<div id="ws-set-lsp"></div><button id="ws-set-lsp-detect">Detect again</button>';
  const el = must(document.getElementById('ws-set-lsp'));
  const btn = instance(document.getElementById('ws-set-lsp-detect'), HTMLButtonElement);
  const snaps: Record<string, unknown>[] = [];
  const snap = (step: string) => snaps.push({ step, html: golden.normalizeHtml(el, { inner: true }), detectDisabled: btn.disabled, calls: calls.splice(0) });
  return { el, btn, snap, snaps, start: () => renderProjectLanguageServers({ id: 'p1' }, el, btn) };
}

afterEach(() => {
  document.body.innerHTML = '';
});

test('lsp: the list, found first, the others folded', async () => {
  const t = setup();
  const done = t.start();
  t.snap('loading');
  await done;
  await tick();
  t.snap('drawn');
  expect(() => golden.matchGolden('lsp-list', t.snaps, { dir: GOLDENS })).not.toThrow();
});

test('lsp: nothing found, and off for the whole app, then Switch On', async () => {
  const t = setup({ on: false, rows: [row({ id: 'rust', label: 'Rust' })] });
  await t.start();
  await tick();
  t.snap('off');
  must(t.el.querySelector<HTMLButtonElement>('.ws-lsp-off button')).click();
  await tick(8);
  t.snap('switched on');
  expect(() => golden.matchGolden('lsp-off', t.snaps, { dir: GOLDENS })).not.toThrow();
});

test('lsp: errors (a reply with an error, a thrown error, off and failing)', async () => {
  const a = setup({ rows: { error: 'No <servers>' } });
  await a.start();
  await tick();
  a.snap('error reply');
  const b = setup({ rows: new Error('boom'), on: false });
  await b.start();
  await tick();
  b.snap('thrown, off');
  const c = setup({ rows: {} });
  await c.start();
  await tick();
  c.snap('empty error');
  expect(() => golden.matchGolden('lsp-errors', [...a.snaps, ...b.snaps, ...c.snaps], { dir: GOLDENS })).not.toThrow();
});

test('lsp: Detect again, then a detection that fails', async () => {
  const t = setup({ on: false });
  await t.start();
  await tick();
  t.snap('drawn');
  t.btn.click();
  t.snap('detecting');
  await tick();
  t.snap('detected');
  expect(() => golden.matchGolden('lsp-detect', t.snaps, { dir: GOLDENS })).not.toThrow();
  const f = setup({ detect: new Error('no folders') });
  await f.start();
  await tick();
  f.btn.click();
  await tick();
  f.snap('failed');
  expect(() => golden.matchGolden('lsp-detect-fail', f.snaps, { dir: GOLDENS })).not.toThrow();
});

test('lsp: a switch that saves, one that fails and goes back, the copy button', async () => {
  const t = setup({ toggle: { error: 'Cannot save' } });
  await t.start();
  await tick();
  const go = must(t.el.querySelector<HTMLInputElement>('.ws-lsp-toggle[data-server="go"]'));
  go.click();
  await tick();
  t.snap('failed toggle');
  const ok = setup();
  await ok.start();
  await tick();
  must(ok.el.querySelector<HTMLInputElement>('.ws-lsp-toggle[data-server="rust"]')).click();
  await tick();
  ok.snap('saved toggle');
  must(ok.el.querySelector<HTMLButtonElement>('.ws-lsp-copy[data-install]')).click();
  await tick(1);
  ok.snap('copied');
  expect(() => golden.matchGolden('lsp-switches', [...t.snaps, ...ok.snaps], { dir: GOLDENS })).not.toThrow();
});
