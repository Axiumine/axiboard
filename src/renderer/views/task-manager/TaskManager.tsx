// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager in React: what process-viewer.js draws into
// #process-viewer-body (the memory and disk cards with their rings, one row per
// session or task with its processes, the footnote; the code graphs, and how
// it all is laid out, are Page.tsx's), drawn from the controller's snapshot
// (controller.ts), and TaskManagerWindow, what
// task-manager.html runs (task-manager-window.js's host and the loop). Same
// DOM, classes, text, dialogs, timers and window.api calls as the legacy
// view: its goldens (testing/golden/r1/__goldens__/task-manager-*.json) pin it.
import * as React from 'react';
import { present } from '../../../common/present';
import { elementOf } from '../../ui/event-target';
import { TaskManagerController } from './controller';
import { Page } from './Page';
import type { Snapshot } from './controller';
import type { OwnerRef, SessionInfo, TaskManagerHost } from './types';

const sliceAt = (node: EventTarget | null): HTMLElement | null => elementOf(node)?.closest<HTMLElement>('[data-slice]') || null;

/** From a session's slice to its row in the list: scroll to it and flash it. */
function showOwnerRow(root: HTMLElement, key: string) {
  const row = [...root.querySelectorAll<HTMLElement>('.pm-owner')].find((el) => el.dataset.key === key);
  if (!row) return;
  row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  row.classList.remove('pm-flash');
  // Reading a size draws the row without the class first: the flash starts again.
  Reflect.get(row, 'offsetWidth');
  row.classList.add('pm-flash');
  setTimeout(() => row.classList.remove('pm-flash'), 1600);
}

/** A session's row, in the table under the cards: the table is shown first when it is not there. */
function showOwner(controller: TaskManagerController, root: HTMLElement, key: string) {
  if (controller.layout.toRam())
    setTimeout(() => {
      showOwnerRow(root, key);
    }, 0);
  else showOwnerRow(root, key);
}

/** The click on a button of a row. */
function runAction(controller: TaskManagerController, action: HTMLElement) {
  const owner = controller.findOwner(action.dataset.key);
  if (owner) {
    switch (action.dataset.action) {
      case 'toggle':
        controller.toggle(owner);
        break;
      case 'open':
        controller.openOwner(owner);
        break;
      case 'stop':
        void controller.stopOwner(owner);
        break;
      case 'force':
        void controller.forceStopOwner(owner);
        break;
      case 'kill':
        void controller.killProcess(owner, Number(action.dataset.pid));
        break;
    }
  }
}

/** The closest element of the selector at or over the target, inside the body. */
function inside(root: HTMLElement | null, target: Element, selector: string): HTMLElement | null {
  const el = target.closest<HTMLElement>(selector);
  return el && root?.contains(el) ? el : null;
}

/** The legacy view's two click listeners on the body, in their order. */
function clickIn(controller: TaskManagerController, root: HTMLElement | null, event: React.MouseEvent) {
  const target = present(elementOf(event.target), 'element clicked');
  const action = inside(root, target, '[data-action]');
  if (action) runAction(controller, action);
  if (target.closest('[data-disk-action="measure"]')) {
    void controller.measureDisks();
    return;
  }
  const expand = inside(root, target, '[data-expand]');
  if (expand) {
    controller.toggleLegend(present(expand.dataset.expand, 'data-expand'));
    return;
  }
  const el = inside(root, target, '[data-owner]');
  if (el && root) showOwner(controller, root, present(el.dataset.owner, 'data-owner'));
}

function keyDownIn(controller: TaskManagerController, wrap: React.RefObject<HTMLDivElement | null>, event: React.KeyboardEvent) {
  if (event.key === 'Escape' && controller.layout.back()) {
    event.stopPropagation();
    return;
  }
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const target = elementOf(event.target);
  const expand = target?.closest<HTMLElement>('[data-expand]');
  if (expand) {
    event.preventDefault();
    controller.toggleLegend(present(expand.dataset.expand, 'data-expand'));
    return;
  }
  const el = target?.closest<HTMLElement>('[data-owner]');
  if (!el || !wrap.current) return;
  event.preventDefault();
  showOwner(controller, wrap.current, present(el.dataset.owner, 'data-owner'));
}

/** What the body listens to: its clicks and keys, and the pointing at a slice of a ring. */
function bodyHandlers(controller: TaskManagerController, wrap: React.RefObject<HTMLDivElement | null>) {
  return {
    onClick: (event: React.MouseEvent) => clickIn(controller, wrap.current, event),
    onKeyDown: (event: React.KeyboardEvent) => keyDownIn(controller, wrap, event),
    onMouseOver: (event: React.MouseEvent) => {
      const el = sliceAt(event.target);
      if (el) controller.pointAt(present(el.dataset.slice, 'data-slice'));
    },
    onMouseOut: (event: React.MouseEvent) => {
      if (!sliceAt(event.target)) return;
      const next = sliceAt(event.relatedTarget);
      controller.pointAt(next ? present(next.dataset.slice, 'data-slice') : null);
    },
    onFocus: (event: React.FocusEvent) => {
      const el = sliceAt(event.target);
      if (el) controller.pointAt(present(el.dataset.slice, 'data-slice'));
    },
    onBlur: (event: React.FocusEvent) => {
      if (sliceAt(event.target) && !sliceAt(event.relatedTarget)) controller.pointAt(null);
    },
  };
}

/** The body of the Task Manager, drawn from the controller. */
export function TaskManagerBody({ controller }: Readonly<{ controller: TaskManagerController }>): React.ReactElement {
  const snap: Snapshot = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const wrap = React.useRef<HTMLDivElement>(null);
  const handlers = bodyHandlers(controller, wrap);

  const { data, error } = snap;
  if (!snap.drawn) return <></>;
  if (error && !data) {
    return (
      <div className="pm-wrap" ref={wrap} {...handlers}>
        <div className="pm-empty">{`Could not read the process list: ${error}`}</div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="pm-wrap" ref={wrap} {...handlers}>
        <div className="pm-empty">Measuring…</div>
      </div>
    );
  }
  return (
    <div className="pm-wrap" ref={wrap} {...handlers}>
      <Page snap={snap} data={data} controller={controller} />
    </div>
  );
}

interface WindowApi {
  getProjects(includeArchived: boolean): Promise<{ sessions?: (SessionInfo & { sessionId: string })[] }[] | null>;
  openInMainWindow(owner: OwnerRef): unknown;
}
const windowApi = (): WindowApi => window.api;

/**
 * task-manager-window.js's host: the sessions' names, read now and every
 * 20 s, and the main window to open a session or a task's output in.
 */
export function standaloneHost(): { host: TaskManagerHost; dispose: () => void } {
  const sessions = new Map<string, SessionInfo>();
  async function loadSessions() {
    try {
      const folders = await windowApi().getProjects(false);
      sessions.clear();
      for (const folder of folders || []) {
        for (const session of folder.sessions || []) sessions.set(session.sessionId, session);
      }
    } catch {
      /* names stay as they were */
    }
  }
  void loadSessions();
  const every = setInterval(() => {
    void loadSessions();
  }, 20000);
  return {
    host: {
      standalone: true,
      sessionFor: (id) => sessions.get(id) || null,
      openOwner: (owner) => {
        windowApi().openInMainWindow(owner);
      },
      stopRequested: () => {},
      stopped: () => {},
      forceStopped: () => {},
    },
    dispose: () => clearInterval(every),
  };
}

/** task-manager.html: the host, then the controller on the page's header and body. */
export function TaskManagerWindow(): React.ReactElement | null {
  const [controller, setController] = React.useState<TaskManagerController | null>(null);
  React.useEffect(() => {
    const { host, dispose } = standaloneHost();
    const made = new TaskManagerController(host, {
      status: document.getElementById('process-viewer-status'),
      refresh: document.getElementById('process-viewer-refresh'),
    });
    setController(made);
    return () => {
      made.dispose();
      dispose();
    };
  }, []);
  return controller ? <Started controller={controller} /> : null;
}

/** Starts the loop once the body is subscribed, as the legacy view draws before it asks. */
function Started({ controller }: Readonly<{ controller: TaskManagerController }>): React.ReactElement {
  React.useEffect(() => {
    controller.start();
  }, [controller]);
  return <TaskManagerBody controller={controller} />;
}

/** The harness of the golden tests: the legacy helpers the view reads, then TaskManagerWindow in task-manager.html. */
export async function renderTaskManagerWindow<V>(
  golden: {
    loadLegacy: (opts: Record<string, unknown>) => Promise<{ window: { document: Document } }>;
    renderReact: (element: React.ReactElement, opts: Record<string, unknown>) => Promise<V>;
  },
  opts: Record<string, unknown>,
): Promise<V> {
  const env = await golden.loadLegacy({
    ...opts,
    page: 'task-manager',
    scripts: ['action-icons.js', 'icons.js', 'session-config.js', 'utils.js'],
  });
  const body = present(env.window.document.getElementById('process-viewer-body'), '#process-viewer-body');
  body.replaceChildren();
  return golden.renderReact(<TaskManagerWindow />, { env, container: '#process-viewer-body', lexical: true });
}
