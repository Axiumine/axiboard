// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Mount a React tree into a container the legacy page owns (#settings-viewer-body,
// a tab's body...). One root per container: mounting again re-renders it.
// `sync` renders before returning (flushSync), for callers that read the DOM
// right after the call, as the legacy ones did with innerHTML.
// Every island sits in an error boundary (IslandBoundary): a view that throws
// while it draws shows a message with a button to draw it again, and the error
// reaches the log; the page's uncaught errors are reported from the first mount.
import { StrictMode } from 'react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { IslandBoundary } from './IslandBoundary';
import { installErrorReports } from './report-error';

const roots = new WeakMap<Element, Root>();

export interface MountOptions {
  /** Render before returning (default false: React schedules it). */
  sync?: boolean;
}

/** Render `element` into `container` (creating its root the first time); returns the root. */
export function mountIsland(container: Element, element: ReactNode, options: MountOptions = {}): Root {
  installErrorReports();
  let root = roots.get(container);
  if (!root) {
    root = createRoot(container);
    roots.set(container, root);
  }
  const tree = (
    <StrictMode>
      <IslandBoundary>{element}</IslandBoundary>
    </StrictMode>
  );
  const target = root;
  if (options.sync) flushSync(() => target.render(tree));
  else target.render(tree);
  return target;
}

/** Unmount the tree mounted in `container`; false when there was none. */
export function unmountIsland(container: Element, options: MountOptions = {}): boolean {
  const root = roots.get(container);
  if (!root) return false;
  roots.delete(container);
  if (options.sync) flushSync(() => root.unmount());
  else root.unmount();
  return true;
}

/** True when a tree is mounted in `container`. */
export function isMounted(container: Element): boolean {
  return roots.has(container);
}
