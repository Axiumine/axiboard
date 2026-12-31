// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Improve prompt window in React: what prompt-improver-view.js draws (the
// session it goes into, the prompt read from the terminal or the improved
// one, the context, the buttons, the error), drawn from the controller's
// snapshot (controller.ts). PromptImproverWindow is prompt-improver.html
// (prompt-improver-window.js). Same DOM, focus, title, api calls and window
// close as the legacy view: its goldens
// (testing/golden/r2/__goldens__/prompt-improver-*.json) pin it.
import * as React from 'react';
import { PromptImproverController, improverModel } from './controller';
import { ICONS } from '../../ui/icons';
import { present } from '../../../common/present';
import type { Dialog, ImproverHost, ImproverState } from './controller';

type Icons = { sparkle(size: number): string; popOut(size: number): string };
const icons = (): Icons => ICONS;

const PI_ICONS = {
  expand: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/></svg>',
  shrink: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14h6v6"/><path d="M20 10h-6V4"/><path d="M14 10l7-7"/><path d="M3 21l7-7"/></svg>',
};

function sourceNote(d: Dialog): string {
  if (d.read.confident) return d.read.text ? 'Read from the terminal. Correct it here if needed.' : "The terminal's prompt was empty: write the prompt here.";
  return `${d.read.reason || "Could not read the terminal's prompt."} Write or paste the prompt here.`;
}

/** Text as HTML, as utils.js's escapeHtml (a text node's serialization). */
const esc = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\u00a0/g, '&nbsp;');

/**
 * Which session the prompt goes into, said plainly (the window is tied to it).
 * Markup, as the legacy view's: the icon is an SVG string of icons.js, put
 * straight in the note.
 */
export function Target({ d }: Readonly<{ d: Dialog }>) {
  const M = improverModel();
  const folder = d.folder ? ` · ${esc(d.folder)}` : '';
  const where = `<strong>${esc(d.title || 'New session')}</strong> <span class="pi-target-meta">${esc(M.cliLabel(d.cli))}${folder}</span>`;
  const rest = d.windowMode
    ? 'the session this window was opened for, even if another session is in front in the main window. You do not need to go back to it: Insert and Replace type there, and the main window then shows it.'
    : 'the session this window was opened for. If you open it in a window of its own and change session, it still goes here.';
  return <div className="pi-target" role="note" dangerouslySetInnerHTML={{ __html: `${icons().sparkle(12)}<span>Goes into ${where}: ${rest}</span>` }} />;
}

function Tools({ d, controller }: Readonly<{ d: Dialog; controller: PromptImproverController }>) {
  if (d.windowMode) return null;
  return (
    <div className="pi-tools">
      {d.expanded ? (
        <button type="button" className="cmdp-tool on pi-expand" title="Back to its size" aria-label="Back to its size" aria-pressed="true" onClick={() => controller.toggleExpanded(present(controller.dialog, 'dialog'))} dangerouslySetInnerHTML={{ __html: PI_ICONS.shrink }}></button>
      ) : (
        <button type="button" className="cmdp-tool pi-expand" title="Expand" aria-label="Expand" aria-pressed="false" onClick={() => controller.toggleExpanded(present(controller.dialog, 'dialog'))} dangerouslySetInnerHTML={{ __html: PI_ICONS.expand }}></button>
      )}
      <button
        type="button"
        className="cmdp-tool pi-window"
        title="Open in a window of its own"
        aria-label="Open in a window of its own"
        disabled={d.running}
        onClick={() => {
          void controller.openWindow(present(controller.dialog, 'dialog'));
        }}
        dangerouslySetInnerHTML={{ __html: icons().popOut(14) }}
      ></button>
    </div>
  );
}

/** What a phase of the dialog draws from. */
type Phase = Readonly<{ d: Dialog; controller: PromptImproverController; live: Dialog; blocker: string | null }>;

/** The prompt read from the terminal, to correct, and the context it is rewritten with. */
function promptBody({ d, live }: Phase) {
  const M = improverModel();
  const label = M.cliLabel(d.engine);
  const target = M.cliLabel(d.cli);
  return (
    <>
      <Target d={d} />
      <div className="gg-field pi-grow">
        <label className="gg-field-label" htmlFor="pi-source">{`Prompt for ${target}`}</label>
        <textarea
          id="pi-source"
          className="gg-field-input pi-text"
          rows={7}
          spellCheck={true}
          disabled={d.running}
          defaultValue={d.original}
          onInput={(e) => {
            live.original = e.currentTarget.value;
          }}
        ></textarea>
        <span className="pi-note">{sourceNote(d)}</span>
      </div>
      <div className="pi-row">
        <span className="pi-how">{`${label} rewrites it with your subscription, out of sight. Context:`}</span>
        <select
          className="gg-field-input pi-mode"
          aria-label="Context"
          disabled={d.running}
          defaultValue={d.mode}
          onChange={(e) => {
            live.mode = e.currentTarget.value;
          }}
        >
          <option value="recent">Prompt and the last turns</option>
          <option value="none">Prompt only</option>
        </select>
      </div>
    </>
  );
}

/** What the button that leaves says: it stops a run first. */
function leaveWord(d: Dialog): string {
  if (d.running) return 'Stop';
  return d.windowMode ? 'Close' : 'Cancel';
}

function promptActions({ d, controller, live }: Phase) {
  return (
    <>
      <button type="button" className="add-project-cancel-btn pi-cancel" onClick={() => (live.running ? controller.stop(live) : controller.close())}>
        {leaveWord(d)}
      </button>
      <button
        type="button"
        className="add-project-add-btn gg-dialog-primary pi-improve"
        disabled={d.running}
        onClick={() => {
          void controller.run(live);
        }}
      >
        {d.running ? (
          <>
            <span className="gg-dialog-spinner" aria-hidden="true"></span>Improving…
          </>
        ) : (
          'Improve'
        )}
      </button>
    </>
  );
}

/** Before the rewrite: the prompt read from the terminal, and the button that improves it. */
function promptPhase(phase: Phase) {
  return { body: promptBody(phase), actions: promptActions(phase) };
}

/** The improved prompt, to correct, with the original one under it. */
function resultBody({ d, live, blocker }: Phase, improved: string) {
  const label = improverModel().cliLabel(d.engine);
  return (
    <>
      <Target d={d} />
      <div className="gg-field pi-grow">
        <label className="gg-field-label" htmlFor="pi-result">
          Improved prompt <span className="pi-meta">{`${label} · ${(d.ms / 1000).toFixed(1)} s`}</span>
        </label>
        <textarea
          id="pi-result"
          className="gg-field-input pi-text"
          rows={12}
          spellCheck={true}
          defaultValue={improved}
          onInput={(e) => {
            live.improved = e.currentTarget.value;
          }}
        ></textarea>
      </div>
      <details className="pi-original">
        <summary>Original prompt</summary>
        <pre>{d.original}</pre>
      </details>
      {blocker ? <span className="pi-note">{blocker}</span> : <span className="pi-note">Nothing is sent: check it in the terminal, then press Enter there.</span>}
    </>
  );
}

function resultActions({ controller, live, blocker }: Phase, copyRef: React.RefObject<HTMLButtonElement | null>) {
  return (
    <>
      <button type="button" className="add-project-cancel-btn pi-cancel" onClick={() => (live.running ? controller.stop(live) : controller.close())}>
        Close
      </button>
      <button type="button" className="add-project-cancel-btn pi-again" onClick={() => controller.again(live)}>
        Try again
      </button>
      <button
        type="button"
        className="add-project-cancel-btn pi-copy"
        ref={copyRef}
        onClick={() => {
          void controller.apply(live, 'copy', copyRef.current);
        }}
      >
        Copy
      </button>
      <button
        type="button"
        className={`${blocker ? 'add-project-add-btn gg-dialog-primary' : 'add-project-cancel-btn'} pi-insert`}
        onClick={() => {
          void controller.apply(live, 'insert');
        }}
      >
        Insert
      </button>
      <button
        type="button"
        className="add-project-add-btn gg-dialog-primary pi-replace"
        disabled={!!blocker}
        onClick={() => {
          void controller.apply(live, 'replace');
        }}
      >
        Replace in terminal
      </button>
    </>
  );
}

/** After it: the improved prompt, and what to do with it. */
function resultPhase(phase: Phase, improved: string, copyRef: React.RefObject<HTMLButtonElement | null>) {
  return { body: resultBody(phase, improved), actions: resultActions(phase, copyRef) };
}

/** The dialog's content, drawn anew at each render() (the legacy view's innerHTML). */
function Content({ d, controller, blocker }: Readonly<{ d: Dialog; controller: PromptImproverController; blocker: string | null }>) {
  const phase: Phase = { d, controller, live: present(controller.dialog, 'dialog'), blocker };
  const copyRef = React.useRef<HTMLButtonElement>(null);
  const { body, actions } = d.improved === null ? promptPhase(phase) : resultPhase(phase, d.improved, copyRef);
  return (
    <>
      <div className="pi-head">
        <h3>Improve prompt</h3>
        <Tools d={d} controller={controller} />
      </div>
      <div className="gg-dialog-body pi-body">{body}</div>
      <div className="gg-dialog-error" role="alert" hidden={!d.error}>
        {d.error || ''}
      </div>
      <div className="add-project-actions pi-actions">{actions}</div>
    </>
  );
}

/** The prompt is focused unless a run is going, the caret after what was read. */
function focusPrompt(el: HTMLElement, running: boolean): void {
  const result = el.querySelector<HTMLTextAreaElement>('#pi-result');
  const source = el.querySelector<HTMLTextAreaElement>('#pi-source');
  const focus = result || source;
  if (focus && !running) {
    focus.focus();
    if (focus === source) focus.setSelectionRange(focus.value.length, focus.value.length);
  }
}

/** Sets the dialog element's own attributes as the legacy view did, then focuses the prompt. */
function useDialogElement(el: HTMLElement | null, d: Dialog | null, seq: number) {
  React.useLayoutEffect(() => {
    if (!el || !d) return;
    el.className = `add-project-dialog gg-dialog pi-dialog${d.expanded ? ' pi-expanded' : ''}${d.windowMode ? ' pi-in-window' : ''}`;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', d.windowMode ? 'false' : 'true');
    el.setAttribute('aria-label', 'Improve prompt');
    el.setAttribute('aria-busy', d.running ? 'true' : 'false');
    focusPrompt(el, d.running);
  }, [el, d, seq]);
}

/** The dialog's content inside `el` (a window's root, or the overlay's dialog). */
export function ImproverDialog({ controller, el }: Readonly<{ controller: PromptImproverController; el: HTMLElement | null }>): React.ReactElement | null {
  const snap = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const d = snap.dialog;
  useDialogElement(el, d, snap.seq);
  if (!d) return null;
  const blocker = d.improved === null ? null : controller.host.replaceBlocker(d);
  return (
    <React.Fragment key={snap.seq}>
      <Content d={d} controller={controller} blocker={blocker} />
    </React.Fragment>
  );
}

type WindowApi = {
  platform?: unknown;
  getPromptImproverWindowState(token: string): Promise<ImproverState | null>;
  getPromptImproverSettings(): Promise<{ settings?: PromptImproverController['settings'] } | null>;
  applyPromptImprovement(request: object): Promise<{ ok: boolean; error?: string } | null>;
  cancelPromptImprovement(sessionId: string): Promise<unknown>;
};
const windowApi = (): WindowApi => window.api;

/** Draws the window from what the page handed over under `token`, unless the window closed meanwhile (`isLive`). */
async function showHandedState(made: PromptImproverController, root: HTMLElement | null, token: string | null, isLive: () => boolean): Promise<void> {
  let state: ImproverState | null;
  try {
    const [taken, info] = await Promise.all([
      token ? windowApi().getPromptImproverWindowState(token) : null,
      windowApi()
        .getPromptImproverSettings()
        .catch(() => null),
    ]);
    state = taken;
    made.settings = (info && info.settings) || null;
  } catch {
    state = null;
  }
  if (!isLive() || !root) return;
  if (!state || !state.sessionId) {
    root.className = 'pi-window-empty';
    root.textContent = 'Nothing to improve here: open Improve prompt again from the session.';
    return;
  }
  document.title = state.title ? `Improve prompt · ${state.title}` : 'Improve prompt';
  made.show(made.newDialog(state, { windowMode: true }));
}

/** prompt-improver.html: the state the page handed over, the window as the dialog. */
export function PromptImproverWindow(): React.ReactElement | null {
  const [controller, setController] = React.useState<PromptImproverController | null>(null);
  const root = React.useMemo(() => document.getElementById('pi-window-root'), []);
  React.useEffect(() => {
    const token = (() => {
      try {
        return new URLSearchParams(location.search).get('token');
      } catch {
        return null;
      }
    })();
    document.body.classList.add('prompt-improver-window');
    const host: ImproverHost = {
      // In a window of its own the terminal is not here: only what was read counts.
      replaceBlocker: (d) => (d.read.confident ? null : "The terminal's prompt could not be read for sure: insert or copy it."),
      apply: (request) => windowApi().applyPromptImprovement(request),
      // Never called: close() of a window of its own ends in window.close() before it reaches the host.
      /* v8 ignore next */
      closed: () => {},
    };
    const made = new PromptImproverController(host);
    setController(made);
    // Closing the window stops a run still going.
    const onUnload = () => {
      const d = made.dialog;
      if (d && d.running)
        windowApi()
          .cancelPromptImprovement(d.sessionId)
          .catch(() => {});
    };
    window.addEventListener('beforeunload', onUnload);
    let live = true;
    void showHandedState(made, root, token, () => live);
    return () => {
      live = false;
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [root]);
  return controller ? <ImproverDialog controller={controller} el={root} /> : null;
}

type Golden<V> = {
  loadLegacy: (opts: Record<string, unknown>) => Promise<object>;
  renderReact: (element: React.ReactElement, opts: Record<string, unknown>) => Promise<V>;
};

/** The harness of the golden tests: prompt-improver.html's helpers, then PromptImproverWindow. */
export async function renderPromptImproverWindow<V>(golden: Golden<V>, opts: Record<string, unknown>): Promise<V> {
  const env = await golden.loadLegacy({ ...opts, page: 'prompt-improver', scripts: ['action-icons.js', 'icons.js', 'session-config.js', 'utils.js'] });
  return golden.renderReact(<PromptImproverWindow />, { env, container: '#pi-window-root', lexical: true });
}
