// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a viewer panel (viewer-panel.ts) talks to: window.api and the page, its types, and the small things its parts share.
import type { EditorView } from '@codemirror/view';
import type { Compartment } from '@codemirror/state';
import { editorGlobal, requireEditorGlobal } from '../../editor/factories';

/** The editor of a viewer: CodeMirror's view, with the wrap compartment the factories attach. */
export type ViewerEditorView = EditorView & { _wrapCompartment?: Compartment };

/** What a file's unsaved text did (file-drafts.js): kept ('dirty') or dropped ('clean'). */
export interface ViewerDraftChange {
  filePath?: string;
  state?: string;
  content?: string | null;
  base?: string | null;
}

/** What open() takes besides the text: how a file read for the panel is shown, and where. */
export interface ViewerOpenPreview {
  /** The version of the file as read (a hash of its bytes): a save sends it back to write only over that file. */
  version?: string | undefined;
  fresh?: boolean;
  missing?: boolean;
  previewUrl?: string;
  previewType?: string;
  base64?: string;
  /** Why a document cannot be shown ('password', 'damaged', 'too-large'). */
  unreadable?: string;
  mimeType?: string;
  line?: number | undefined;
  column?: number | undefined;
}

/** What api().readFileForPanel answers. */
export type ViewerFileResult = ViewerOpenPreview & { ok?: boolean; error?: string; content: string };

/** The members of window.api this file calls (window.api is typed loosely: see common/ipc/types.d.ts). */
export interface ViewerApi {
  platform: string;
  readFileForPanel?(filePath: string): Promise<ViewerFileResult>;
  watchFile?(filePath: string): unknown;
  unwatchFile?(filePath: string): unknown;
  onFileChanged?(callback: (filePath: string) => void): unknown;
  onDraftChanged?(callback: (change: ViewerDraftChange) => void): unknown;
  getDraft?(filePath: string): { content?: unknown; base?: unknown } | null | undefined;
  setDraft?(filePath: string, draft: { content: string; base: string | null }): { ok?: boolean; error?: string } | null | undefined;
  removeDraft?(filePath: string, change?: ViewerDraftChange): unknown;
  getFileChangeBase?(filePath: string): Promise<{ base?: unknown } | null | undefined>;
  confirmUnsavedChanges?(name: string | undefined): Promise<string>;
  revealFile(filePath: string): unknown;
  openExternal(url: string): Promise<unknown>;
  openPath(target: string): Promise<unknown>;
  resolveDocumentLink(
    reference: string,
    fromFile: string,
  ): Promise<
    | {
        directory?: boolean;
        viewable?: boolean;
        filePath: string;
        line?: number;
        column?: number;
      }
    | null
    | undefined
  >;
  openFileExternally(filePath: string, projectRoot: string | null): Promise<{ ok?: boolean; error?: string } | null | undefined>;
  shareFile(filePath: string): Promise<{ ok?: boolean; error?: string } | null | undefined>;
}

/** The page globals the viewer reads: what the head script (theme-boot.js) put on window, read when used. */
interface ViewerPageGlobals {
  AppTheme?: { frame(frame: HTMLIFrameElement, stylesheet: string): void };
}

/** window.api as the viewer reads it: what an older preload or a test's world may lack is optional (the overload says so). */
export function api(): ViewerApi;
export function api(): object {
  return window.api;
}
/** The file as the panel reads it. An older preload has no read: that throws. */
export function readForPanel(filePath: string): Promise<ViewerFileResult> {
  const bridge = api();
  if (!bridge.readFileForPanel) throw new TypeError('No readFileForPanel');
  return bridge.readFileForPanel(filePath);
}
export const page = (): ViewerPageGlobals => window;
/** clearTimeout of a timer that may not be set. */
export type Timer = ReturnType<typeof setTimeout>;
/** The editor's own bars, remembered on the element it sits in (editor/find.ts). */
export type EditorHost = HTMLElement & { _cmSearchBar?: unknown; _cmGotoLine?: unknown; _cmSymbolPicker?: unknown };
export const clearTimer = (timer: Timer | null): void => clearTimeout(timer ?? undefined);

/** The Preview/Source choice kept under `key`: `byDefault` until one is made. */
export function storedPreview(key: string | undefined, byDefault: boolean): boolean {
  if (!key) return false;
  const value = localStorage.getItem(key);
  return value === null ? byDefault : value === 'true';
}

// How long after the last edit the draft is written, and the longest it waits
// while the typing goes on.
export const VIEWER_DRAFT_DELAY_MS = 300;
export const VIEWER_DRAFT_MAX_WAIT_MS = 2000;
/** Whether two texts differ in their line breaks at most. */
export function sameViewerText(a: string | null | undefined, b: string | null | undefined): boolean {
  return editorGlobal('cmNormalizeEol') ? requireEditorGlobal('cmNormalizeEol')(a, '\n') === requireEditorGlobal('cmNormalizeEol')(b, '\n') : a === b;
}
