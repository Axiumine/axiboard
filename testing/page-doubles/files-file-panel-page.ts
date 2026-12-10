// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Test double (R23e) of src/renderer/views/files/file-panel-page.ts as it was before R23: the viewers'
// globals, the editor bundle's diff views, the session maps and the Files tab's reveal looked up on window
// when used, so the classic test bundles (testing/forward-globals.js REPLACED) and the goldens' worlds
// (vi.mock) that stub them on window keep working; the real module imports them now.
// What the session file panel (file-panel.ts) reads from the page, always when
// it is called, never at load: the viewers' globals (EditorTabs, ViewerPanel,
// the file entry helpers, flashButtonText: views/viewer/install.ts publishes
// them), the diff views of the editor bundle, the app's session maps and the
// explorer's reveal. A test's context stubs any of them on window.
import type { EditorTabs } from '../../src/renderer/views/viewer/editor-tabs';
import type { FileActionChange, FileEntry } from '../../src/renderer/views/viewer/file-actions';
import type { ViewerPanel } from '../../src/renderer/views/viewer/viewer-panel';
import { pageGlobal } from '../page-global';
import type { ViewerPageHooks } from '../../src/renderer/views/viewer/page-hooks';

type Fn<A extends unknown[], R> = (...args: A) => R;

/** The globals of the page, as window members. */
interface PageMembers {
  EditorTabs: typeof EditorTabs;
  ViewerPanel: typeof ViewerPanel;
  projectEntryPath: Fn<[string, string?], string>;
  remapFileActionPath: Fn<[string | null | undefined, FileActionChange], string | null | undefined>;
  remapFileActionRelative: Fn<[string, string | null | undefined, FileActionChange], string | null | undefined>;
  openUnsupportedFile: Fn<[{ code?: string } | null | undefined, string, string?], Promise<boolean>>;
  bindFileEntryMenu: Fn<[HTMLElement, string, FileEntry, (() => unknown)?], void>;
  editorProjectName: Fn<[string], string>;
  editorProjectRoot: Fn<[string], { root: string } | null>;
  editorRelativePath: Fn<[string | null | undefined, string], string | null>;
  flashButtonText: Fn<[HTMLElement, string, number?], void>;
  projectTreeReveal?: Fn<[unknown], (() => void) | null>;
  applyProjectFileAction?: Fn<[unknown], unknown>;
  createMergeViewer: Fn<[HTMLElement, string, string, string], DiffView>;
  createUnifiedMergeViewer: Fn<[HTMLElement, string, string, string], DiffView>;
  cmGetText?: Fn<[DiffView], string>;
}

/** A diff view of the editor bundle (a merge view, or the unified one), as the panel uses it. */
export interface DiffView {
  dom: HTMLElement;
  destroy(): void;
  state: { doc: { toString(): string } };
  /** The editable side of a side by side view. */
  b?: DiffView;
}

/** A session as app.js keeps it, as far as the panel reads it. */
interface SessionLike { projectPath?: string }
interface OpenSessionLike { session?: SessionLike; fitAddon?: { fit(): void } }

const members = (): PageMembers => window as unknown as PageMembers;

/** A global function of the page; absent, it throws as the bare name did. */
function member<K extends keyof PageMembers>(name: K): NonNullable<PageMembers[K]> {
  const value = members()[name];
  if (value === undefined) throw new ReferenceError(`${name} is not defined`);
  return value as NonNullable<PageMembers[K]>;
}

export const page = {
  /** The viewers' index-only hooks, as the page's globals when they are called (a missing one: as its old `typeof` guard skipped it). */
  indexHooks: (): ViewerPageHooks => ({
    applyProjectFileAction: async (result) => { const fn = members().applyProjectFileAction; if (typeof fn === 'function') await fn(result); },
    projectTreeReveal: (tab) => page.projectTreeReveal(tab),
    gitChangesConfirm: (options) => {
      const fn = (window as unknown as Record<string, unknown>).gitChangesConfirm;
      if (typeof fn !== 'function') throw new ReferenceError('gitChangesConfirm is not defined');
      return (fn as (o: typeof options) => Promise<boolean>)(options);
    },
  }),
  editorTabs: (): typeof EditorTabs => member('EditorTabs'),
  viewerPanel: (): typeof ViewerPanel => member('ViewerPanel'),
  projectEntryPath: (root: string, relativePath?: string): string => member('projectEntryPath')(root, relativePath),
  remapFileActionPath: (value: string | null | undefined, change: FileActionChange): string | null | undefined => member('remapFileActionPath')(value, change),
  remapFileActionRelative: (root: string, relativePath: string | null | undefined, change: FileActionChange): string | null | undefined => member('remapFileActionRelative')(root, relativePath, change),
  openUnsupportedFile: (result: { code?: string } | null | undefined, filePath: string, projectRoot?: string): Promise<boolean> => member('openUnsupportedFile')(result, filePath, projectRoot),
  bindFileEntryMenu: (row: HTMLElement, root: string, entry: FileEntry, open?: () => unknown): void => member('bindFileEntryMenu')(row, root, entry, open),
  editorProjectName: (filePath: string): string => member('editorProjectName')(filePath),
  editorProjectRoot: (filePath: string): { root: string } | null => member('editorProjectRoot')(filePath),
  editorRelativePath: (root: string | null | undefined, filePath: string): string | null => member('editorRelativePath')(root, filePath),
  flashButtonText: (button: HTMLElement, text: string): void => member('flashButtonText')(button, text),
  /** Reveal in Explorer View of the project's Files tab, when the page has one (the guard of the bare global). */
  projectTreeReveal: (tab: unknown): (() => void) | null => {
    const reveal = members().projectTreeReveal;
    return typeof reveal === 'function' ? reveal(tab) : null;
  },
  createMergeViewer: (parent: HTMLElement, oldContent: string, newContent: string, filePath: string): DiffView => member('createMergeViewer')(parent, oldContent, newContent, filePath),
  createUnifiedMergeViewer: (parent: HTMLElement, oldContent: string, newContent: string, filePath: string): DiffView => member('createUnifiedMergeViewer')(parent, oldContent, newContent, filePath),
  /** A diff editor's text with its file's line breaks (CRLF stays CRLF). */
  diffEditorText: (view: DiffView): string => {
    const getText = members().cmGetText;
    return getText ? getText(view) : view.state.doc.toString();
  },
  /** The session as app.js knows it: open, listed or pending. */
  session(sessionId: string): SessionLike | null {
    let session: SessionLike | null | undefined = null;
    const open = pageGlobal<Map<string, unknown>>('openSessions');
    if (open) session = (open.get(sessionId) as OpenSessionLike | undefined)?.session;
    const known = pageGlobal<Map<string, unknown>>('sessionMap');
    if (!session && known) session = known.get(sessionId) as SessionLike | undefined;
    const pending = pageGlobal<Map<string, unknown>>('pendingSessions');
    if (!session && pending) session = (pending.get(sessionId) as OpenSessionLike | undefined)?.session;
    return session || null;
  },
  /** The terminal of an open session, to refit. */
  terminalOf(sessionId: string): { fit(): void } | null {
    const open = pageGlobal<Map<string, unknown>>('openSessions');
    return open ? (open.get(sessionId) as OpenSessionLike | undefined)?.fitAddon || null : null;
  },
};
