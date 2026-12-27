// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The island of views/task-manager/ProcessViewer.tsx as one component that publishes openProcessViewer and
// closeProcessViewer on window, and the harness of the golden tests, which used to live there
// (testing/page-names/README.md).
import * as React from 'react';
import { setupProcessViewer } from '../../../../src/renderer/views/task-manager/ProcessViewer';
import { TaskManagerBody } from '../../../../src/renderer/views/task-manager/TaskManager';
import type { TaskManagerController } from '../../../../src/renderer/views/task-manager/controller';

/**
 * The island in #process-viewer-body, as one component (the golden tests):
 * it publishes openProcessViewer and closeProcessViewer on window.
 */
export function ProcessViewer(): React.ReactElement | null {
  const [controller, setController] = React.useState<TaskManagerController | null>(null);
  React.useEffect(() => {
    const made = setupProcessViewer();
    Object.assign(window, { openProcessViewer: () => made.controller.openViewer() });
    Object.assign(window, { closeProcessViewer: () => made.controller.closeViewer() });
    setController(made.controller);
    return () => {
      made.dispose();
      Reflect.deleteProperty(window, 'openProcessViewer');
      Reflect.deleteProperty(window, 'closeProcessViewer');
    };
  }, []);
  return controller ? <TaskManagerBody controller={controller} /> : null;
}

/** The harness of the golden tests: the legacy helpers, then the island in index.html. */
export async function renderProcessViewer<V>(
  golden: {
    loadLegacy: (opts: Record<string, unknown>) => Promise<object>;
    renderReact: (element: React.ReactElement, opts: Record<string, unknown>) => Promise<V>;
  },
  opts: Record<string, unknown>,
): Promise<V> {
  const env = await golden.loadLegacy(opts);
  return golden.renderReact(<ProcessViewer />, { env, container: '#process-viewer-body', lexical: true });
}
