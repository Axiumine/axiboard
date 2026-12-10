// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager in React: what process-viewer.js draws into
// #process-viewer-body (the memory and disk cards with their rings, one row
// per session or task with its processes, the footnote), drawn from the
// controller's snapshot (controller.ts), and TaskManagerWindow, what
// task-manager.html runs (task-manager-window.js's host and the loop). Same
// DOM, classes, text, dialogs, timers and window.api calls as the legacy
// view: its goldens (testing/golden/r1/__goldens__/task-manager-*.json) pin it.
import * as React from 'react';
import { TaskManagerController, ownerKey } from './controller';
import { Summary } from './Summary';
import { OwnerRow } from './OwnerRow';
import type { Snapshot } from './controller';
import type { OwnerRef, SessionInfo, TaskManagerHost } from './types';

function measureNote(memoryMeasure: string | undefined): string {
  if (memoryMeasure === 'footprint') {
    return 'Memory is each process\'s footprint, as Activity Monitor shows it (memory the system compressed included), summed over a session\'s whole process tree: the CLI, its MCP servers and anything it started. In use is Activity Monitor\'s Memory Used: app memory, wired and compressed; files kept in cache are left out. The app counts its window, helpers and terminal host (herdr-core).';
  }
  if (memoryMeasure === 'working-set') {
    return 'Memory is the working set of each session\'s whole process tree: the CLI, its MCP servers and anything it started. Memory shared between processes can be counted more than once. In use is everything but the available memory.';
  }
  return 'Memory is the resident memory (RSS) of each session\'s whole process tree: the CLI, its MCP servers and anything it started. Memory shared between processes can be counted more than once. In use is everything but the available memory.';
}

const sliceAt = (node: EventTarget | null): HTMLElement | null =>
  (node as Element | null)?.closest?.('[data-slice]') as HTMLElement | null || null;

/** From a session's slice to its row in the list: scroll to it and flash it. */
function showOwnerRow(root: HTMLElement, key: string) {
  const row = [...root.querySelectorAll<HTMLElement>('.pm-owner')].find(el => el.dataset.key === key);
  if (!row) return;
  row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  row.classList.remove('pm-flash');
  void row.offsetWidth;
  row.classList.add('pm-flash');
  setTimeout(() => row.classList.remove('pm-flash'), 1600);
}

/** The body of the Task Manager, drawn from the controller. */
export function TaskManagerBody({ controller }: { controller: TaskManagerController }): React.ReactElement {
  const snap: Snapshot = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const wrap = React.useRef<HTMLDivElement>(null);

  // The legacy view's two click listeners on the body, in their order.
  const onClick = (event: React.MouseEvent) => {
    const root = wrap.current;
    const target = event.target as Element;
    const action = target.closest<HTMLElement>('[data-action]');
    if (action && root?.contains(action)) {
      const owner = controller.findOwner(action.dataset.key);
      if (owner) {
        switch (action.dataset.action) {
          case 'toggle': controller.toggle(owner); break;
          case 'open': controller.openOwner(owner); break;
          case 'stop': void controller.stopOwner(owner); break;
          case 'force': void controller.forceStopOwner(owner); break;
          case 'kill': void controller.killProcess(owner, Number(action.dataset.pid)); break;
        }
      }
    }
    if (target.closest?.('[data-disk-action="measure"]')) { void controller.measureDisks(); return; }
    const expand = target.closest?.<HTMLElement>('[data-expand]');
    if (expand && root?.contains(expand)) { controller.toggleLegend(expand.dataset.expand!); return; }
    const el = target.closest?.<HTMLElement>('[data-owner]');
    if (el && root?.contains(el)) showOwnerRow(root, el.dataset.owner!);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target as Element;
    const expand = target.closest?.<HTMLElement>('[data-expand]');
    if (expand) { event.preventDefault(); controller.toggleLegend(expand.dataset.expand!); return; }
    const el = target.closest?.<HTMLElement>('[data-owner]');
    if (!el || !wrap.current) return;
    event.preventDefault();
    showOwnerRow(wrap.current, el.dataset.owner!);
  };
  const handlers = {
    onClick,
    onKeyDown,
    onMouseOver: (event: React.MouseEvent) => { const el = sliceAt(event.target); if (el) controller.pointAt(el.dataset.slice!); },
    onMouseOut: (event: React.MouseEvent) => {
      if (!sliceAt(event.target)) return;
      const next = sliceAt(event.relatedTarget);
      controller.pointAt(next ? next.dataset.slice! : null);
    },
    onFocus: (event: React.FocusEvent) => { const el = sliceAt(event.target); if (el) controller.pointAt(el.dataset.slice!); },
    onBlur: (event: React.FocusEvent) => { if (sliceAt(event.target) && !sliceAt(event.relatedTarget)) controller.pointAt(null); },
  };

  const { data, error } = snap;
  if (!snap.drawn) return <></>;
  if (error && !data) {
    return <div className="pm-wrap" ref={wrap} {...handlers}><div className="pm-empty">{`Could not read the process list: ${error}`}</div></div>;
  }
  if (!data) {
    return <div className="pm-wrap" ref={wrap} {...handlers}><div className="pm-empty">Measuring…</div></div>;
  }
  const owners = data.owners;
  const maxBytes = owners.reduce((max, owner) => Math.max(max, owner.rssBytes), 0);
  const notes = [measureNote(data.memoryMeasure)];
  if (data.platform === 'win32') notes.push('CPU is not measured on Windows, and a WSL session only shows its Windows-side process.');
  return (
    <div className="pm-wrap" ref={wrap} {...handlers}>
      <Summary snap={snap} data={data} host={controller.host} />
      <div className="pm-table">
        <div className="pm-row pm-head">
          <span></span><span>Name</span><span className="pm-num">Procs</span><span className="pm-num">CPU</span><span className="pm-sorted">RAM ↓</span><span>Uptime</span><span></span>
        </div>
        {owners.length
          ? owners.map(owner => <OwnerRow key={ownerKey(owner)} owner={owner} maxBytes={maxBytes} snap={snap} data={data} host={controller.host} />)
          : <div className="pm-empty">No session or task is running.</div>}
      </div>
      <p className="pm-footnote">{notes.map((note, i) => <React.Fragment key={i}>{i ? <br /> : null}{note}</React.Fragment>)}</p>
    </div>
  );
}

interface WindowApi {
  getProjects(includeArchived: boolean): Promise<{ sessions?: (SessionInfo & { sessionId: string })[] }[] | null>;
  openInMainWindow(owner: OwnerRef): unknown;
}
const windowApi = (): WindowApi => (window as unknown as { api: WindowApi }).api;

/**
 * task-manager-window.js's host: the sessions' names, read now and every
 * 20 s, and the main window to open a session or a task's output in.
 */
export function standaloneHost(): { host: TaskManagerHost; dispose(): void } {
  const sessions = new Map<string, SessionInfo>();
  async function loadSessions() {
    try {
      const folders = await windowApi().getProjects(false);
      sessions.clear();
      for (const folder of folders || []) {
        for (const session of folder.sessions || []) sessions.set(session.sessionId, session);
      }
    } catch { /* names stay as they were */ }
  }
  void loadSessions();
  const every = setInterval(() => { void loadSessions(); }, 20000);
  return {
    host: {
      standalone: true,
      sessionFor: (id) => sessions.get(id) || null,
      openOwner: (owner) => { windowApi().openInMainWindow(owner); },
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
    return () => { made.dispose(); dispose(); };
  }, []);
  return controller ? <Started controller={controller} /> : null;
}

/** Starts the loop once the body is subscribed, as the legacy view draws before it asks. */
function Started({ controller }: { controller: TaskManagerController }): React.ReactElement {
  React.useEffect(() => { controller.start(); }, [controller]);
  return <TaskManagerBody controller={controller} />;
}

/** The harness of the golden tests: the legacy helpers the view reads, then TaskManagerWindow in task-manager.html. */
export async function renderTaskManagerWindow<V>(golden: {
  loadLegacy: (opts: object) => Promise<{ eval(code: string): unknown; window: Record<string, unknown> }>;
  renderReact: (element: React.ReactElement, opts: object) => Promise<V>;
}, opts: object): Promise<V> {
  const env = await golden.loadLegacy({
    ...opts,
    page: 'task-manager',
    scripts: ['action-icons.js', 'icons.js', 'session-config.js', 'utils.js'],
  });
  const body = (env.window.document as Document).getElementById('process-viewer-body')!;
  body.replaceChildren();
  return golden.renderReact(<TaskManagerWindow />, { env, container: '#process-viewer-body', lexical: true });
}
