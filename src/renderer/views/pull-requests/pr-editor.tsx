// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message editor of the Pull Requests view (the former pull-request-markdown.js:
// prEditorHtml and prWireEditor): Write and Preview tabs (the preview is asked
// of GitHub through a callback), the draft kept in a drafts map so a repaint
// puts it back, Cmd/Ctrl+Enter for the main button, Escape for Cancel, and a
// busy state while an action runs. One component for both the static markup
// (renderToStaticMarkup) and the live editor.
import { elementOf } from '../../ui/event-target';
import { maybe } from '../../../common/maybe';
import { reasonOf } from '../../../common/unknown-values';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactElement, type RefObject } from 'react';
import { escapeHtml } from './commits-checks-helpers';
import { safeHtml } from './pr-markdown';

export type EditorButton = { act: string; label: string; primary?: boolean; danger?: boolean };

/** What an action can do to the editor while it runs. */
export type PrEditorUi = {
  setError(text: string): void;
  /** Empty the text box (the draft is the caller's to drop). */
  clear(): void;
};

/** What the preview callback resolves to: GitHub's HTML for the text, or an error. */
export type PrEditorPreviewResult = { ok?: boolean; html?: string; error?: string } | null | undefined;

/** The drafts of the view: a Map keeps each editor's text under its key. */
export type PrEditorDrafts = { get(key: string): string | undefined; set(key: string, value: string): unknown };

export type PrEditorProps = {
  /** Names the editor: its draft and its place on the page. */
  editorKey: string;
  /** The text to start with, when the drafts have none for the key. */
  text?: string | undefined;
  /** Keeps the text under `editorKey` as it is typed, and gives it back when the editor is painted again. */
  drafts?: PrEditorDrafts;
  placeholder?: string | undefined;
  /** Its actions, the last primary one taking Cmd/Ctrl+Enter. */
  buttons?: EditorButton[] | undefined;
  /** A Cancel button (and Escape) that closes it. */
  cancel?: boolean | undefined;
  hint?: string | undefined;
  /** GitHub's rendering of the text, for the Preview tab. */
  preview?: ((text: string) => Promise<PrEditorPreviewResult> | PrEditorPreviewResult) | undefined;
  /** Runs a button: its act, the text, and `ui.setError`. A throw is shown as the error. */
  onAction?: (act: string, text: string, ui: PrEditorUi) => unknown;
  /** Cancel (button or Escape). */
  onCancel?: () => void;
  onTextChange?: (text: string) => void;
  /** Put the cursor at the end of the text once painted. */
  focus?: boolean | undefined;
};

type Mode = 'write' | 'preview';

const NOTHING = '<p class="pr-muted">Nothing to preview.</p>';
const RENDERING = '<p class="pr-muted"><span class="git-loading-dot"></span>Rendering…</p>';

/** Whether the editor is still on the page: an answer that comes later is dropped. */
function useMounted(): RefObject<boolean> {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

type EditorFocus = { inputRef: RefObject<HTMLTextAreaElement | null>; requestFocus: () => void };

/** The text box and its focus: at the end of the text once painted (`focus`), and again when asked. */
function useEditorFocus(focus: boolean): EditorFocus {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [focusTick, setFocusTick] = useState(0);

  useEffect(() => {
    const input = inputRef.current;
    if (focus && input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
    // Once, when painted: the legacy editor is wired once per paint.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, when painted

  // The textarea is focused once it is shown and enabled again (after the tab or a failed action).
  useEffect(() => {
    if (focusTick > 0) inputRef.current?.focus();
  }, [focusTick]);

  const requestFocus = useCallback(() => setFocusTick((n) => n + 1), []);
  return { inputRef, requestFocus };
}

/** What the tabs and the buttons of an editor work on. */
type EditorParts = EditorFocus & { initial: string; mounted: RefObject<boolean> };

/** What the text box holds; before it is there, the text it starts with. */
const boxText = (input: RefObject<HTMLTextAreaElement | null>, initial: string): string => input.current?.value ?? initial;

/** What the Preview tab shows for the answer about `current`. */
function previewed(result: PrEditorPreviewResult, current: string): string {
  return result?.ok ? safeHtml(result.html, current) || NOTHING : `<p class="pr-editor-error-inline">${escapeHtml(result?.error || 'The preview could not be made.')}</p>`;
}

/** Write or Preview, and GitHub's rendering of the text for the second. */
function usePreview(preview: PrEditorProps['preview'], { inputRef, initial, mounted, requestFocus }: EditorParts): { mode: Mode; previewHtml: string; showMode: (next: Mode) => Promise<void> } {
  const [mode, setMode] = useState<Mode>('write');
  const [previewHtml, setPreviewHtml] = useState('');
  const modeRef = useRef<Mode>('write');

  const showMode = async (next: Mode): Promise<void> => {
    modeRef.current = next;
    setMode(next);
    if (next === 'write') {
      requestFocus();
      return;
    }
    const current = boxText(inputRef, initial);
    if (!current.trim()) {
      setPreviewHtml(NOTHING);
      return;
    }
    setPreviewHtml(RENDERING);
    // As the legacy editor: a preview that rejects leaves "Rendering…", and the rejection goes on.
    const result: PrEditorPreviewResult = preview ? await preview(current) : { error: 'No preview here.' };
    if (!mounted.current || modeRef.current === 'write') return;
    setPreviewHtml(previewed(result, current));
  };
  return { mode, previewHtml, showMode };
}

type EditorRun = {
  error: string;
  setError: (text: string) => void;
  busyAct: string | null;
  busyRef: RefObject<boolean>;
  ran: ReadonlySet<string>;
  run: (act: string) => Promise<void>;
};

type EditorHandlers = { onAction: PrEditorProps['onAction']; onCancel: PrEditorProps['onCancel'] };

/** Runs a button: one at a time, its error shown until the text changes or an action starts. */
function useEditorRun({ onAction, onCancel }: EditorHandlers, { inputRef, initial, mounted, requestFocus }: EditorParts): EditorRun {
  const [error, setError] = useState('');
  const [busyAct, setBusyAct] = useState<string | null>(null);
  // A button that ran an action keeps its label as data-label (the legacy editor left it there once the action was over).
  const [ran, setRan] = useState<ReadonlySet<string>>(() => new Set());
  const busyRef = useRef(false);

  const run = async (act: string): Promise<void> => {
    if (busyRef.current) return;
    if (act === 'cancel') {
      onCancel?.();
      return;
    }
    setError('');
    busyRef.current = true;
    setRan((prev) => (prev.has(act) ? prev : new Set(prev).add(act)));
    setBusyAct(act);
    let failed = false;
    try {
      await onAction?.(act, boxText(inputRef, initial), {
        setError: (message) => {
          failed = true;
          setError(message || '');
        },
        clear: () => {
          if (inputRef.current) inputRef.current.value = '';
        },
      });
    } catch (err) {
      failed = true;
      setError(reasonOf(err));
    } finally {
      if (mounted.current) {
        busyRef.current = false;
        setBusyAct(null);
      }
    }
    if (failed && mounted.current) requestFocus();
  };
  return { error, setError, busyAct, busyRef, ran, run };
}

/** Cmd/Ctrl+Enter runs the last primary button, Escape cancels. */
function editorKeyDown(e: KeyboardEvent<HTMLTextAreaElement>, buttons: EditorButton[], { busyRef, run }: EditorRun, cancel: { on: boolean; act: (() => void) | undefined }): void {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
    e.preventDefault();
    const primary = [...buttons].reverse().find((b) => b.primary);
    if (primary && !busyRef.current) void run(primary.act);
  } else if (e.key === 'Escape' && cancel.on) {
    e.preventDefault();
    e.stopPropagation();
    cancel.act?.();
  }
}

/** Links inside GitHub's text open in the browser, never in the app's window. */
function openPreviewLink(e: MouseEvent<HTMLDivElement>): void {
  const link = elementOf(e.target)?.closest<HTMLAnchorElement>('a[href]');
  if (!link || !e.currentTarget.contains(link)) return;
  e.preventDefault();
  const href = link.href || link.getAttribute('href') || '';
  // A test's page may lack the preload's calls.
  if (/^https?:\/\//i.test(href)) void maybe<Partial<Window['api']>>(window.api)?.openExternal?.(href);
}

function EditorTabs({ write, busy, onShow }: Readonly<{ write: boolean; busy: boolean; onShow: (mode: Mode) => Promise<void> }>): ReactElement {
  return (
    <div className="pr-editor-tabs" role="tablist">
      <button
        type="button"
        className={`pr-editor-tab${write ? ' on' : ''}`}
        data-mode="write"
        role="tab"
        aria-selected={write}
        disabled={busy}
        onClick={() => {
          void onShow('write');
        }}
      >
        Write
      </button>
      <button
        type="button"
        className={`pr-editor-tab${write ? '' : ' on'}`}
        data-mode="preview"
        role="tab"
        aria-selected={!write}
        disabled={busy}
        onClick={() => {
          void onShow('preview');
        }}
      >
        Preview
      </button>
    </div>
  );
}

type EditorActionsProps = Readonly<{ hint: string; cancel: boolean; buttons: EditorButton[]; state: EditorRun }>;

/** The hint, Cancel and the editor's buttons, the one running with a spinner. */
function EditorActions({ hint, cancel, buttons, state }: EditorActionsProps): ReactElement {
  const { busyAct, ran, run } = state;
  const busy = busyAct !== null;
  const label = (act: string, text_: string): ReactElement | string =>
    busyAct === act ? (
      <>
        <span className="gg-dialog-spinner" aria-hidden="true" />
        {text_}
      </>
    ) : (
      text_
    );
  return (
    <div className="pr-editor-actions">
      <span className="pr-editor-hint">{hint || 'Markdown is supported. ⌘↵ to send.'}</span>
      {cancel ? (
        <button
          type="button"
          className="ws-ghost ws-ghost--sm"
          data-editor-act="cancel"
          disabled={busy}
          onClick={() => {
            void run('cancel');
          }}
        >
          Cancel
        </button>
      ) : null}
      {buttons.map((b) => (
        <button
          key={b.act}
          type="button"
          className={`ws-btn ws-btn--sm${b.primary ? ' ws-btn--primary' : ''}${b.danger ? ' pr-editor-danger' : ''}`}
          data-editor-act={b.act}
          data-primary={b.primary ? '1' : undefined}
          data-label={ran.has(b.act) ? b.label : undefined}
          disabled={busy}
          onClick={() => {
            void run(b.act);
          }}
        >
          {label(b.act, b.label)}
        </button>
      ))}
    </div>
  );
}

/**
 * One editor: Write and Preview tabs, the text, an error line and its buttons.
 * Starts on Write. The text lives in the component and, when `drafts` is given,
 * in the drafts too; a button spins and every control is off while its action
 * runs; an error stays shown until the text changes or an action starts.
 */
export function PrEditor({ editorKey, text = '', drafts, placeholder = 'Leave a comment', buttons = [], cancel = false, hint = '', preview, onAction, onCancel, onTextChange, focus = false }: Readonly<PrEditorProps>): ReactElement {
  // The text box is uncontrolled: its text is what the box holds (its markup keeps the text it started with, as the legacy box did).
  const [initial] = useState(() => drafts?.get(editorKey) ?? text);
  const mounted = useMounted();
  const { inputRef, requestFocus } = useEditorFocus(focus);
  const parts: EditorParts = { inputRef, requestFocus, initial, mounted };
  const { mode, previewHtml, showMode } = usePreview(preview, parts);
  const state = useEditorRun({ onAction, onCancel }, parts);
  const write = mode === 'write';
  const busy = state.busyAct !== null;

  return (
    <div className={`pr-editor${busy ? ' is-busy' : ''}`} data-editor={editorKey}>
      <EditorTabs write={write} busy={busy} onShow={showMode} />
      <textarea
        ref={inputRef}
        className="pr-editor-input"
        rows={4}
        placeholder={placeholder}
        aria-label={placeholder}
        hidden={!write}
        disabled={busy}
        defaultValue={initial}
        onChange={(e) => {
          const next = e.target.value;
          drafts?.set(editorKey, next);
          state.setError('');
          onTextChange?.(next);
        }}
        onKeyDown={(e) => editorKeyDown(e, buttons, state, { on: cancel, act: onCancel })}
      />
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- a constant, GitHub's preview made safe by DOMPurify, or an escaped error message */}
      <div className="pr-editor-preview pr-md" hidden={write} onClick={openPreviewLink} dangerouslySetInnerHTML={{ __html: previewHtml }} />
      <div className="pr-editor-error" role="alert" hidden={!state.error}>
        {state.error}
      </div>
      <EditorActions hint={hint} cancel={cancel} buttons={buttons} state={state} />
    </div>
  );
}
