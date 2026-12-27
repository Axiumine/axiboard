// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the cases of the detached sidebar's overlays stand on: a second window
// (an iframe), a bridge to it, the record of the times the main window was
// brought forward, and a sweep of what a case leaves open in either window.
import { afterEach, beforeAll, vi } from 'vitest';
import type { SidebarBridge } from './two-windows';
import { unchecked } from '../../../../testing/stand-in';

export interface SidebarStage {
  /** Set before the first case. */
  bridge: SidebarBridge;
  child: Window;
  readonly reveals: unknown[];
  /** The window whose body holds `selector`: the sidebar's (`child`), this one, or none. */
  readonly whereIs: (selector: string) => 'child' | 'main' | null;
}

interface StageOptions {
  /** What is removed from both bodies after each case. */
  readonly sweep: string;
  readonly before?: () => void;
  readonly close?: () => void;
}

export function pressIn(win: Window): void {
  win.dispatchEvent(new (unchecked<typeof globalThis>(win).MouseEvent)('pointerdown'));
}

export function sidebarStage(makeBridge: (win: Window) => SidebarBridge, { sweep, before, close }: StageOptions): SidebarStage {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

  const page = unchecked<Record<string, unknown>>(window);
  const reveals: unknown[] = [];
  const stage: SidebarStage = unchecked<SidebarStage>({
    reveals,
    whereIs: (selector: string) => {
      const holders = [
        ['child', stage.child.document],
        ['main', document],
      ] as const;
      return holders.find(([, doc]) => doc.body.querySelector(selector))?.[0] ?? null;
    },
  });

  beforeAll(() => {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    stage.child = unchecked<Window>(frame.contentWindow);
    stage.bridge = makeBridge(window);
    page.sidebarBridge = stage.bridge;
    before?.();
    page.api = {
      revealMainFromSidebar: (...args: unknown[]) => {
        reveals.push(args);
        return Promise.resolve();
      },
    };
  });

  afterEach(() => {
    close?.();
    stage.bridge.detach();
    reveals.length = 0;
    vi.useRealTimers();
    for (const body of [document.body, stage.child.document.body]) {
      for (const el of Array.from(body.querySelectorAll(sweep))) el.remove();
    }
  });

  return stage;
}
