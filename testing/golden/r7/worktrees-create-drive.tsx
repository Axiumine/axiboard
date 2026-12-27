// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How worktrees-create.golden.test.tsx drives the New worktree dialog: the frame it opens, the controls it types
// in and picks from, and the steps both sides take, with what each one left.
import { vi } from 'vitest';
import { golden } from '../../golden-api';
import { must } from '../../must';

export interface Ui {
  dialog: HTMLElement;
  setError(text: string): void;
  setConfirm(label: string, enabled?: boolean): void;
}
export interface DialogOptions {
  title: string;
  html: string;
  confirm: string;
  wide?: boolean;
  danger?: boolean;
  onReady(ui: Ui): void;
  submit(ui: Ui): Promise<unknown>;
}
export interface Frame {
  dialog: HTMLElement;
  ui: Ui;
  opts: DialogOptions;
  errors: string[];
  confirms: unknown[];
}
export type Calls = unknown[][];

export const norm = (node: Node) => golden.normalizeHtml(node, { inner: true });
export const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export const flush = async () => {
  await vi.advanceTimersByTimeAsync(400);
};

const input = (f: Frame, sel: string): HTMLInputElement => must(f.dialog.querySelector<HTMLInputElement>(sel), sel);
const select = (f: Frame, sel: string): HTMLSelectElement => must(f.dialog.querySelector<HTMLSelectElement>(sel), sel);
export function fire(el: Element, type: string) {
  el.dispatchEvent(new Event(type, { bubbles: true }));
}
export function type(f: Frame, sel: string, value: string) {
  const el = input(f, sel);
  el.value = value;
  fire(el, 'input');
}
function choose(f: Frame, sel: string, value: string) {
  const el = select(f, sel);
  el.value = value;
  fire(el, 'change');
}
function mode(f: Frame, value: string) {
  const el = input(f, `input[name="wt-c-mode"][value="${value}"]`);
  el.checked = true;
  fire(el, 'change');
}

function snap(f: Frame, calls: Calls, marks: Record<string, unknown>[]) {
  marks.push({
    html: norm(f.dialog),
    calls: clone(calls.splice(0)),
    errors: f.errors.splice(0),
  });
}

/** The steps both sides take: type, choose, click, submit. */
export async function steps(f: Frame, calls: Calls, marks: Record<string, unknown>[], submit: () => Promise<unknown>) {
  snap(f, calls, marks);
  type(f, '#wt-c-branch', 'feat/x');
  await flush();
  snap(f, calls, marks);
  mode(f, 'existing');
  await flush();
  choose(f, '#wt-c-existing', 'feat/cart');
  await flush();
  snap(f, calls, marks);
  mode(f, 'remote');
  await flush();
  if (select(f, '#wt-c-remote').options.length > 1) choose(f, '#wt-c-remote', 'upstream/dev');
  type(f, '#wt-c-local', 'dev-local');
  await flush();
  snap(f, calls, marks);
  mode(f, 'detached');
  await flush();
  snap(f, calls, marks);
  input(f, '#wt-c-browse').click();
  await flush();
  snap(f, calls, marks);
  type(f, '#wt-c-path', '/work/demo/mine');
  mode(f, 'new');
  type(f, '#wt-c-branch', 'feat/y');
  await flush();
  snap(f, calls, marks);
  type(f, '#wt-c-branch', '');
  marks.push({ submitEmpty: await submit() });
  snap(f, calls, marks);
  type(f, '#wt-c-branch', 'feat/x');
  mode(f, 'remote');
  choose(f, '#wt-c-remote', input(f, '#wt-c-remote').value);
  marks.push({ submitRemote: await submit() });
  snap(f, calls, marks);
  mode(f, 'existing');
  marks.push({ submitExisting: await submit() });
  mode(f, 'detached');
  marks.push({ submitDetached: await submit() });
  mode(f, 'new');
  for (const box of f.dialog.querySelectorAll<HTMLInputElement>('#wt-c-env input[data-env]')) box.checked = true;
  const post = f.dialog.querySelector<HTMLInputElement>('#wt-c-post');
  if (post) post.checked = false;
  input(f, '#wt-c-after').value = 'terminal';
  marks.push({ submitNew: await submit() });
  snap(f, calls, marks);
}
