// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The clicks repo-tabs.golden.test.tsx makes on the legacy tabs and on RepoTabs: the handlers that record them,
// every name and checkbox clicked in turn, and which boxes are ticked afterwards.
import { act } from '@testing-library/react';
import { vi } from 'vitest';
import type { RepoTabRepo } from '../../../src/renderer/views/worktrees/repo-tabs';

export interface Handlers {
  onOnly?: (repo: RepoTabRepo) => void;
  onToggle?: (repo: RepoTabRepo) => boolean | undefined;
}

export interface Calls {
  only: RepoTabRepo[];
  toggle: RepoTabRepo[];
  parentClicks: number;
}
export type ToggleResult = boolean | undefined | 'absent';

export interface Driven {
  calls: Calls;
  boxes: boolean[];
  html: string;
}

export function makeHandlers(toggleResult: ToggleResult, calls: Calls): Handlers {
  const handlers: Handlers = {
    onOnly: vi.fn((repo: RepoTabRepo) => {
      calls.only.push(repo);
    }),
  };
  if (toggleResult !== 'absent') {
    handlers.onToggle = vi.fn((repo: RepoTabRepo) => {
      calls.toggle.push(repo);
      return toggleResult;
    });
  }
  return handlers;
}

export function clickAll(container: Element, order: 'names' | 'boxes'): void {
  const names = () => container.querySelectorAll<HTMLElement>('.gg-repo-name');
  const boxes = () => container.querySelectorAll<HTMLElement>('.gg-repo-check');
  const sequence = order === 'names' ? [names, boxes] : [boxes, names];
  for (const group of sequence) {
    for (const el of Array.from(group())) {
      act(() => {
        el.click();
      });
    }
  }
}

export const boxesOf = (container: Element): boolean[] => Array.from(container.querySelectorAll<HTMLInputElement>('.gg-repo-check')).map((box) => box.checked);
