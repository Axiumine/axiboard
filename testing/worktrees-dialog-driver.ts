// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a scenario of the Worktrees tab's dialogs does to the open dialog (worktrees-action-dialogs.golden.test.tsx),
// and what it records of it at each step.
/// <reference lib="dom" />
import { golden } from './golden-api';

/** A node's content as the goldens hold it, with the live state of its controls. */
export const norm = (node: Node) => golden.normalizeHtml(node, { inner: true, formState: true });

export const flush = (ms = 15) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface Driver {
  snap(label: string): void;
  flush(ms?: number): Promise<void>;
  click(sel: string): Promise<void>;
  change(sel: string, value: string): Promise<void>;
  input(sel: string, value: string): Promise<void>;
  escape(): Promise<void>;
}

/** An element whose value can be written: a select, an input, a textarea. */
const hasValue = (node: HTMLElement): node is HTMLElement & { value: string } => 'value' in node;

function el(sel: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(sel);
  if (!found) throw new Error(`no ${sel}`);
  return found;
}

function field(sel: string): HTMLElement & { value: string } {
  const node = el(sel);
  if (!hasValue(node)) throw new Error(`${sel} holds no value`);
  return node;
}

/** `value` typed or picked in the field `sel`, and the event that says so. */
async function write(sel: string, value: string, event: 'change' | 'input'): Promise<void> {
  const node = field(sel);
  node.value = value;
  node.dispatchEvent(new Event(event, { bubbles: true }));
  await flush();
}

/** The driver of one run: `steps` gets a record at each snap. */
export function driver(steps: unknown[], projectId: string, tabState: (id: string) => { dialogOpen: unknown }): Driver {
  return {
    snap: (label) => {
      const overlay = document.querySelector('.add-project-overlay');
      steps.push({ label, dialog: overlay ? norm(overlay) : null, dialogOpen: tabState(projectId).dialogOpen });
    },
    flush,
    click: async (sel) => {
      el(sel).click();
      await flush();
    },
    change: (sel, value) => write(sel, value, 'change'),
    input: (sel, value) => write(sel, value, 'input'),
    escape: async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await flush();
    },
  };
}
