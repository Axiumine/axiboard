// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Drives a page of the Actions view on screen: answers its dialogs, reads what it shows and copies.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';
import type { ReactNode } from 'react';
import type { Asked } from '../../../src/ui/dialog-store';
import type { FakeLink } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';

export async function mount(t: TestContext, node: ReactNode, link: FakeLink): Promise<Rendered> {
  const screen = await renderInShell(node, createHosts(link, 'github.actions', { projectId: 'p1' }), { width: 250, height: 40 });
  t.after(screen.destroy);
  return screen;
}

type Of<K extends Asked['kind']> = Extract<Asked, { readonly kind: K }>;

const isKind = <K extends Asked['kind']>(one: Asked, kind: K): one is Of<K> => one.kind === kind;

/** The dialog on screen, of this kind. */
export function asked<K extends Asked['kind']>(screen: Rendered, kind: K): Of<K> {
  const one = screen.hosts.dialogs.asked.get()[0];
  if (!one || !isKind(one, kind)) throw new Error(`No ${kind} is asked`);
  return one;
}

export const isAsking = (screen: Rendered): boolean => screen.hosts.dialogs.asked.get().length > 0;

export const titles = (screen: Rendered): string[] => asked(screen, 'pick').choices.map((one) => one.title);

/** Answers a pick with the choice of this title. */
export async function choose(screen: Rendered, title: string): Promise<void> {
  const pick = asked(screen, 'pick');
  const found = pick.choices.find((one) => one.title === title);
  assert.ok(found, `${title} is not offered: ${pick.choices.map((one) => one.title).join(', ')}`);
  await screen.run(() => pick.answer(found.id));
}

/** Answers a pick by the id of a choice, or leaves it with null. */
export const pickId = (screen: Rendered, id: string | null): Promise<void> => screen.run(() => asked(screen, 'pick').answer(id));

export const confirm = (screen: Rendered, yes = true): Promise<void> => screen.run(() => asked(screen, 'confirm').answer(yes));

export const write = (screen: Rendered, text: string | null): Promise<void> => screen.run(() => asked(screen, 'prompt').answer(text));

/**
 * What the status line is told from now on. Kept as it is said: on a page that was there from the start, the key that
 * makes an error is the one that takes it away.
 */
export function notices(t: TestContext, screen: Rendered): string[] {
  const said: string[] = [];
  t.mock.method(screen.hosts.dialogs.dialogs, 'notice', (text: string) => {
    said.push(text);
  });
  return said;
}

export async function shows(screen: Rendered, ...texts: string[]): Promise<void> {
  const frame = await screen.frame();
  for (const text of texts) assert.ok(frame.includes(text), `Not on screen: ${text}\n${frame}`);
}

export async function hides(screen: Rendered, ...texts: string[]): Promise<void> {
  const frame = await screen.frame();
  for (const text of texts) assert.ok(!frame.includes(text), `On screen: ${text}\n${frame}`);
}

/** What the page copies from now on. */
export function copies(t: TestContext, screen: Rendered): string[] {
  const copied: string[] = [];
  t.mock.method(screen.setup.renderer, 'copyToClipboardOSC52', (text: string) => {
    copied.push(text);
    return true;
  });
  return copied;
}

export async function tempFolder(t: TestContext): Promise<string> {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'axb-actions-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

/** Waits for what takes the disk. */
export async function until(screen: Rendered, done: () => boolean): Promise<void> {
  for (const end = performance.now() + 60_000; !done() && performance.now() < end;) await screen.run(() => new Promise((resolve) => setTimeout(resolve, 5)));
  assert.ok(done(), 'It did not happen');
}
