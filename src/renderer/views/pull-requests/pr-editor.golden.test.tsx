// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message editor of the Pull Requests view (the one React component in
// pr-editor.tsx), driven through the interactions of the legacy editor
// (prEditorHtml + prWireEditor): typing, the
// Write and Preview tabs (the preview through a callback), Cmd/Ctrl+Enter,
// Escape, each button, the busy state, errors, and a repaint that puts the
// draft back. Per step the normalized HTML, the callbacks called, the
// window.api calls, the focused element and the draft are compared. The golden
// (testing/golden/r10/__goldens__/editor-flow.json) was written from the legacy
// side before the former pull-request-markdown.js went (git history has that
// driver); the ported wirer that matched it (markdown.ts, removed when the
// editor became live React) and the component both met it.
// Run: npx vitest run src/renderer/views/pull-requests/pr-editor.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { golden } from '../../../../testing/golden-api';
import '../../../../testing/pull-requests-page-setup';
import { describe, expect, test } from 'vitest';
import path from 'node:path';
import { createElement } from 'react';
import { PrEditor } from './pr-editor';
import type { EditorButton, PrEditorPreviewResult } from './pr-editor';
import { first, must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r10/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

// ---- Scenarios ----

type PreviewMode = 'none' | 'ok' | 'error' | 'notok' | 'null' | 'empty-html' | 'deferred';
type ActionMode = 'ok' | 'setError' | 'throw' | 'deferred';

interface Cfg {
  key: string;
  text?: string;
  placeholder?: string;
  hint?: string;
  buttons: EditorButton[];
  cancel?: boolean;
  focus?: boolean;
  drafts?: Record<string, string>;
  preview?: PreviewMode;
  action?: ActionMode;
  purify?: boolean;
}

type Step =
  | { do: 'type'; text: string }
  | { do: 'tab'; mode: 'write' | 'preview' }
  | { do: 'key'; key: string; mods?: Record<string, boolean> | undefined }
  | { do: 'click'; sel: string }
  | { do: 'resolve'; what: 'preview' | 'action'; value?: unknown }
  | { do: 'reject'; what: 'preview' | 'action'; message: string }
  | { do: 'repaint' };

const ONE: EditorButton[] = [{ act: 'comment', label: 'Comment', primary: true }];
const TWO: EditorButton[] = [
  { act: 'close', label: 'Close with comment' },
  { act: 'comment', label: 'Comment', primary: true },
];
const TWO_PRIMARY: EditorButton[] = [
  { act: 'first', label: 'First', primary: true },
  { act: 'second', label: 'Second <b>', primary: true },
];
const DANGER: EditorButton[] = [
  { act: 'delete', label: 'Delete', danger: true },
  { act: 'save', label: 'Save', primary: true },
];

const CMD = { metaKey: true };
const CTRL = { ctrlKey: true };
const act = (name: string): Step => ({ do: 'click', sel: `[data-editor-act="${name}"]` });
const type = (text: string): Step => ({ do: 'type', text });
const tab = (mode: 'write' | 'preview'): Step => ({ do: 'tab', mode });
const key = (k: string, mods?: Record<string, boolean>): Step => ({ do: 'key', key: k, mods });

const SCENARIOS: Record<string, { cfg: Cfg; steps: Step[] }> = {
  'write and send': {
    cfg: { key: 'composer:1', buttons: ONE },
    steps: [type('Hello'), type('Hello **world**'), act('comment')],
  },
  'send an empty text': {
    cfg: { key: 'composer:1', buttons: ONE },
    steps: [act('comment')],
  },
  'initial text, hint, placeholder': {
    cfg: { key: 'edit:IC_1', text: 'First line\n\nsecond <b>&</b> "quoted"', placeholder: 'Describe the change', hint: 'Be <kind>.', buttons: DANGER, cancel: true },
    steps: [act('save'), act('delete'), act('cancel')],
  },
  'preview with GitHub html': {
    cfg: { key: 'composer:1', buttons: ONE, preview: 'ok', purify: true },
    steps: [type('Hello **world**'), tab('preview'), tab('write'), tab('preview'), { do: 'click', sel: '.pr-editor-preview a' }, tab('write'), type('Hello again'), tab('preview')],
  },
  'preview without DOMPurify': {
    cfg: { key: 'composer:1', buttons: ONE, preview: 'ok' },
    steps: [type('a <b>plain</b> text'), tab('preview'), tab('write')],
  },
  'preview waits for GitHub': {
    cfg: { key: 'composer:1', buttons: ONE, preview: 'deferred', purify: true },
    steps: [type('text'), tab('preview'), { do: 'resolve', what: 'preview', value: { ok: true, html: '<p>Rendered</p>' } }],
  },
  'preview answer after going back to Write is dropped': {
    cfg: { key: 'composer:1', buttons: ONE, preview: 'deferred', purify: true },
    steps: [type('text'), tab('preview'), tab('write'), { do: 'resolve', what: 'preview', value: { ok: true, html: '<p>Late</p>' } }, tab('preview'), { do: 'resolve', what: 'preview', value: { ok: true, html: '<p>Second</p>' } }],
  },
  'preview error from GitHub': {
    cfg: { key: 'composer:1', buttons: ONE, preview: 'error', purify: true },
    steps: [type('text'), tab('preview'), tab('write')],
  },
  'preview not ok, no message': {
    cfg: { key: 'composer:1', buttons: ONE, preview: 'notok', purify: true },
    steps: [type('text'), tab('preview')],
  },
  'preview with no answer': {
    cfg: { key: 'composer:1', buttons: ONE, preview: 'null', purify: true },
    steps: [type('text'), tab('preview')],
  },
  'preview with empty html': {
    cfg: { key: 'composer:1', buttons: ONE, preview: 'empty-html', purify: true },
    steps: [type('text'), tab('preview')],
  },
  'no preview callback': {
    cfg: { key: 'composer:1', buttons: ONE, preview: 'none', purify: true },
    steps: [type('text'), tab('preview'), tab('write')],
  },
  'preview of an empty text': {
    cfg: { key: 'composer:1', buttons: ONE, preview: 'ok', purify: true },
    steps: [tab('preview'), tab('write'), type('   \n '), tab('preview'), tab('write')],
  },
  'Cmd and Ctrl Enter send with the last primary button': {
    cfg: { key: 'composer:1', buttons: TWO_PRIMARY },
    steps: [type('text'), key('Enter', CMD), key('Enter', CTRL), key('Enter'), key('Enter', { metaKey: true, isComposing: true }), key('Enter', { shiftKey: true }), key('a', CMD)],
  },
  'Cmd Enter with a main button and a secondary one': {
    cfg: { key: 'composer:1', buttons: TWO },
    steps: [type('text'), key('Enter', CMD), act('close')],
  },
  'Cmd Enter with no primary button': {
    cfg: { key: 'composer:1', buttons: [{ act: 'x', label: 'X' }] },
    steps: [type('text'), key('Enter', CMD)],
  },
  'Escape without Cancel does nothing': {
    cfg: { key: 'composer:1', buttons: ONE },
    steps: [type('text'), key('Escape')],
  },
  'Escape and the Cancel button': {
    cfg: { key: 'reply:T1', buttons: [{ act: 'reply', label: 'Reply', primary: true }], cancel: true },
    steps: [type('text'), key('Escape'), act('cancel'), key('Enter', CMD)],
  },
  'busy while the action runs': {
    cfg: { key: 'composer:1', buttons: TWO, cancel: true, action: 'deferred' },
    steps: [type('text'), act('comment'), act('comment'), act('close'), act('cancel'), key('Enter', CMD), key('Escape'), tab('preview'), { do: 'resolve', what: 'action' }],
  },
  'Cmd Enter starts the action': {
    cfg: { key: 'composer:1', buttons: ONE, action: 'deferred' },
    steps: [type('text'), key('Enter', CMD), { do: 'resolve', what: 'action' }],
  },
  'the action sets an error': {
    cfg: { key: 'composer:1', buttons: ONE, action: 'setError' },
    steps: [type('text'), act('comment'), type('text again'), act('comment')],
  },
  'the action sets an error after it ran for a while': {
    cfg: { key: 'composer:1', buttons: ONE, action: 'deferred' },
    steps: [type('text'), act('comment'), { do: 'resolve', what: 'action', value: 'GitHub did not take the comment.' }],
  },
  'the action throws': {
    cfg: { key: 'composer:1', buttons: ONE, action: 'throw' },
    steps: [type('text'), act('comment'), type('x')],
  },
  'the action rejects while busy': {
    cfg: { key: 'composer:1', buttons: ONE, action: 'deferred' },
    steps: [type('text'), act('comment'), { do: 'reject', what: 'action', message: 'Network down' }],
  },
  'a failed action from the Preview tab': {
    cfg: { key: 'composer:1', buttons: ONE, action: 'setError', preview: 'ok', purify: true },
    steps: [type('text'), tab('preview'), act('comment')],
  },
  'the draft is kept and a repaint puts it back': {
    cfg: { key: 'composer:1', buttons: ONE, preview: 'ok', purify: true },
    steps: [type('draft one'), tab('preview'), { do: 'repaint' }, type('draft two'), { do: 'repaint' }, tab('preview'), tab('write'), type(''), { do: 'repaint' }],
  },
  'a draft in the drafts wins over the text': {
    cfg: { key: 'edit:IC_9', text: 'from the message', drafts: { 'edit:IC_9': 'saved draft' }, buttons: ONE, cancel: true },
    steps: [act('comment'), { do: 'repaint' }],
  },
  'an emptied draft is put back empty': {
    cfg: { key: 'edit:IC_9', text: 'from the message', drafts: { 'edit:IC_9': '' }, buttons: ONE },
    steps: [type('abc'), type(''), { do: 'repaint' }],
  },
  'a repaint while an action runs': {
    cfg: { key: 'composer:1', buttons: ONE, action: 'deferred' },
    steps: [type('text'), act('comment'), { do: 'repaint' }, { do: 'resolve', what: 'action' }, act('comment')],
  },
  'a repaint clears the error': {
    cfg: { key: 'composer:1', buttons: ONE, action: 'setError' },
    steps: [type('text'), act('comment'), { do: 'repaint' }],
  },
  'focus puts the cursor at the end': {
    cfg: { key: 'edit:description', text: 'abc\ndef', buttons: ONE, cancel: true, focus: true },
    steps: [tab('preview'), tab('write'), { do: 'repaint' }],
  },
  'the Write tab focuses the text': {
    cfg: { key: 'composer:1', buttons: ONE, preview: 'ok', purify: true },
    steps: [tab('preview'), tab('write')],
  },
};

// ---- Handlers both sides are given ----

interface Deferred {
  resolve(value: unknown): void;
  reject(error: Error): void;
}
type Log = unknown[];

function harness(cfg: Cfg) {
  const log: Log = [];
  const pending = { preview: unchecked<Deferred[]>([]), action: unchecked<Deferred[]>([]) };
  const drafts = new Map<string, string>(Object.entries(cfg.drafts ?? {}));
  const deferred = (list: Deferred[]) =>
    new Promise<unknown>((resolve, reject) => {
      list.push({ resolve, reject });
    });
  const mode = cfg.preview ?? 'none';
  const preview =
    mode === 'none'
      ? undefined
      : (text: string): Promise<PrEditorPreviewResult> => {
          log.push(['preview', text]);
          if (mode === 'deferred') return unchecked<Promise<PrEditorPreviewResult>>(deferred(pending.preview));
          if (mode === 'ok') return Promise.resolve({ ok: true, html: '<p>Hello <strong>world</strong> <a href="https://example.com/x">a link</a> <a href="#local">local</a></p><script>bad()</script>' });
          if (mode === 'error') return Promise.resolve({ error: 'Rate <limited>' });
          if (mode === 'notok') return Promise.resolve({ ok: false });
          if (mode === 'empty-html') return Promise.resolve({ ok: true, html: '' });
          return Promise.resolve(null);
        };
  const onAction = async (name: string, text: string, ui: { setError(text: string): void }): Promise<void> => {
    log.push(['action', name, text]);
    const how = cfg.action ?? 'ok';
    if (how === 'setError') ui.setError('GitHub did not take it');
    else if (how === 'throw') throw new Error('boom');
    else if (how === 'deferred') {
      const value = await deferred(pending.action);
      if (typeof value === 'string') ui.setError(value);
    }
  };
  const onCancel = (): void => {
    log.push(['cancel']);
  };
  const settle = (list: Deferred[], step: { value?: unknown; message?: string }, reject: boolean): void => {
    const next = list.shift();
    if (!next) throw new Error('nothing is waiting');
    if (reject) next.reject(new Error(step.message));
    else next.resolve(step.value);
  };
  return { log, pending, drafts, preview, onAction, onCancel, settle };
}

// ---- Drivers: the same operations on the ported editor and on the React component ----

interface Env {
  window: { KeyboardEvent: new (type: string, init: object) => Event };
  document: Document;
  fake: { take(): unknown };
  click(sel: string): Promise<unknown>;
  input(sel: string, value: string): Promise<unknown>;
  run<T>(fn: (win: Env['window']) => T): Promise<T>;
  snapshot(sel: string, opts: { normalize: object; extra: object }): { html: string; calls: unknown[] };
  close(): void;
  unmount?(): Promise<void>;
  rerender?(element: unknown): Promise<void>;
  errors: Error[];
}

interface Driver {
  env: Env;
  repaint(): Promise<void>;
  end(): Promise<void>;
}

const fakePurify = {
  addHook(): void {
    /* the hooks are not run */
  },
  sanitize(html: string): string {
    return html.replace(/<script[\s\S]*?<\/script>/gi, '');
  },
};

async function reactDriver(cfg: Cfg, h: ReturnType<typeof harness>): Promise<Driver> {
  let paints = 0;
  const element = () =>
    createElement(PrEditor, {
      key: `paint-${paints}`,
      editorKey: cfg.key,
      text: cfg.text,
      placeholder: cfg.placeholder,
      hint: cfg.hint,
      buttons: cfg.buttons,
      cancel: cfg.cancel,
      focus: cfg.focus,
      drafts: h.drafts,
      preview: h.preview,
      onAction: h.onAction,
      onCancel: h.onCancel,
    });
  const base: Env = golden.createEnv({ time: 1_700_000_000_000, globals: cfg.purify ? { DOMPurify: fakePurify } : {} });
  const env: Env = await golden.renderReact(element(), { env: base });
  return {
    env,
    // A new key: the editor is painted again, as the legacy view paints it again.
    repaint: async () => {
      paints += 1;
      await must(env.rerender)(element());
    },
    end: async () => {
      await must(env.unmount)();
    },
  };
}

// ---- The run ----

/** What is focused, as a short selector. */
function describeActive(doc: Document): string {
  const el = doc.activeElement;
  if (!el || el === doc.body) return 'body';
  const classes = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean).join('.');
  const dotted = classes ? '.' + classes : '';
  const marked = (name: string): string => {
    const value = el.getAttribute(name);
    return value ? `[${value}]` : '';
  };
  return `${el.localName}${dotted}${marked('data-editor-act')}${marked('data-mode')}`;
}

function describeStep(step: Step): string {
  if (step.do === 'type') return `type ${JSON.stringify(step.text)}`;
  if (step.do === 'tab') return `tab ${step.mode}`;
  if (step.do === 'key') return `key ${step.key}${step.mods ? ' ' + Object.keys(step.mods).join('+') : ''}`;
  if (step.do === 'click') return `click ${step.sel}`;
  if (step.do === 'resolve') return `resolve ${step.what} ${JSON.stringify(step.value ?? null)}`;
  if (step.do === 'reject') return `reject ${step.what} ${step.message}`;
  return 'repaint';
}

async function runScenario(cfg: Cfg, steps: Step[]): Promise<unknown[]> {
  const h = harness(cfg);
  const driver = await reactDriver(cfg, h);
  const { env } = driver;
  const out: unknown[] = [];
  const capture = (label: string, extra: Record<string, unknown> = {}): void => {
    const input = unchecked<HTMLTextAreaElement | null>(env.document.querySelector('.pr-editor-input'));
    const shot = env.snapshot('.pr-editor', { normalize: { ignoreAttrs: ['data-label'] }, extra: {} });
    out.push({
      step: label,
      ...shot,
      // The text child of the textarea is its default value: React keeps it in step with the value
      // as it is typed, the legacy markup leaves it. What counts is the live value, the `@value` of the normalization.
      html: shot.html.replace(/(<textarea\b[^>]*>)[\s\S]*?(<\/textarea>)/, '$1$2'),
      callbacks: h.log.splice(0),
      active: describeActive(env.document),
      selection: input ? [input.selectionStart, input.selectionEnd] : null,
      draft: h.drafts.get(cfg.key) ?? null,
      ...extra,
    });
  };
  /** A click as a browser makes it: a disabled button gets none (jsdom runs a legacy `onclick` on it all the same). */
  const press = async (sel: string): Promise<void> => {
    const target = unchecked<HTMLButtonElement | null>(env.document.querySelector(sel));
    if (target && !target.disabled) await env.click(sel);
  };
  capture('painted');
  for (const step of steps) {
    let extra: Record<string, unknown> = {};
    if (step.do === 'type') await env.input('.pr-editor-input', step.text);
    else if (step.do === 'tab') await press(`.pr-editor-tab[data-mode="${step.mode}"]`);
    else if (step.do === 'click') await press(step.sel);
    else if (step.do === 'repaint') await driver.repaint();
    else if (step.do === 'resolve' || step.do === 'reject') {
      await env.run(() => {
        h.settle(h.pending[step.what], step, step.do === 'reject');
      });
    } else {
      extra = await env.run((win) => {
        const area = first(env.document, '.pr-editor-input');
        let reached = false;
        const spy = (): void => {
          reached = true;
        };
        env.document.body.addEventListener('keydown', spy);
        const event = new win.KeyboardEvent('keydown', { key: step.key, bubbles: true, cancelable: true, ...step.mods });
        const notPrevented = area.dispatchEvent(event);
        env.document.body.removeEventListener('keydown', spy);
        return { prevented: !notPrevented, reachedBody: reached };
      });
    }
    capture(describeStep(step), extra);
  }
  if (env.errors.length) throw must(env.errors[0], 'the first error of the page');
  await driver.end();
  return out;
}

async function runAll(): Promise<Record<string, unknown[]>> {
  const result: Record<string, unknown[]> = {};
  for (const [name, { cfg, steps }] of Object.entries(SCENARIOS)) result[name] = await runScenario(cfg, steps);
  return result;
}

describe('the message editor', () => {
  test('React PrEditor equals the golden, step by step', { skip, timeout: TIMEOUT * 4 }, async () => {
    golden.matchGolden('editor-flow', await runAll(), { dir: GOLDENS });
  });

  test('the scenarios cover each interaction', () => {
    const used = new Set(Object.values(SCENARIOS).flatMap((s) => s.steps.map((step) => step.do)));
    expect(used).toEqual(new Set(['click', 'key', 'rejec' + 't', 'repaint', 'resolve', 'tab', 'type']));
  });
});
