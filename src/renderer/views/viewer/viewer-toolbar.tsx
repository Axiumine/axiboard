// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/**
 * viewer-toolbar.js — Shared toolbar factory for all CodeMirror viewer panels.
 *
 * Creates a consistent toolbar with title, path, and action buttons.
 * Used by plan viewer, memory viewer, and file panel.
 *
 * The markup is the React component in ViewerToolbar.tsx, rendered into the
 * toolbar's root element before createViewerToolbar returns (mountIsland with
 * sync), so the elements of the handle are the real DOM the callers attach
 * listeners to and append to. The setters change the toolbar's state and
 * render it again, at once, so the DOM is the component's. It imports the app's icons (ICONS, ActionIcons).
 */
import { mountIsland } from '../../app/mount';
import type { EditorView } from '@codemirror/view';
import { ViewerToolbar, emptyViewerToolbarRefs, initialViewerToolbarState } from './ViewerToolbar';
import type { ViewerToolbarButton, ViewerToolbarButtonState, ViewerToolbarFlags, ViewerToolbarProps, ViewerToolbarState } from './ViewerToolbar';
import { registerKeys } from '../../app/keymap/keymap';
import { ICONS } from '../../ui/icons';
import { actionIconSvg } from '../../../../shared/src/action-icons';
import { INLINE_COLORED, currentPainter } from '../../theme/paint';
import type { CSSProperties } from 'react';
import { sanitizeMarkdownHtml } from '../../ui/markdown-html';
import { markdownText } from './markdown-text';
import { editorGlobal } from '../../editor/factories';
import { maybe } from '../../../common/maybe';
import { present } from '../../../common/present';

export type { ViewerToolbarButton, ViewerToolbarButtonState, ViewerToolbarFlags } from './ViewerToolbar';

// The buttons that open something take the app's own icons for it
// (action-icons.js, loaded before this file, the same on the phone): the
// default application, the file manager, a window of its own.
export function viewerActionIconSvg(name: Parameters<typeof actionIconSvg>[0]): string {
  return actionIconSvg(name, 14);
}

/**
 * Flash a button with a brief color change to indicate success.
 * For icon buttons: flashes green. For text buttons: replaces text temporarily.
 */
const FLASH: CSSProperties = { color: '#3ecf5a', borderColor: 'rgba(62,207,90,0.4)' };

export function flashButtonText(btn: HTMLElement, text: string, duration = 1200): void {
  if (btn.classList.contains('fp-icon-btn')) {
    // Icon button — flash color instead of replacing content
    // In the theme's terms (a toolbar button's colours: theme/paint.ts), and again if the theme changes meanwhile.
    const paint = (): void => {
      const flash = btn.matches(INLINE_COLORED) ? currentPainter().style(FLASH) : FLASH;
      btn.style.color = String(flash.color);
      btn.style.borderColor = String(flash.borderColor);
    };
    paint();
    window.addEventListener('app-theme-changed', paint);
    setTimeout(() => {
      window.removeEventListener('app-theme-changed', paint);
      btn.style.color = '';
      btn.style.borderColor = '';
    }, duration);
  } else {
    // The button's own nodes are put back, not a copy made from their markup.
    const original = [...btn.childNodes];
    btn.textContent = text;
    setTimeout(() => {
      btn.replaceChildren(...original);
    }, duration);
  }
}

export interface MarkdownPreviewToggle {
  editorEl: HTMLElement;
  previewEl: HTMLElement;
  toggleBtn: HTMLElement;
  editorView?: EditorView | null;
  isPreview?: boolean;
  storageKey?: string;
}

/** The text in `editorView`, '' without one. */
function textInEditor(editorView: EditorView | null | undefined): string {
  if (!editorView) return '';
  const getText = editorGlobal('cmGetText');
  return getText ? getText(editorView) : editorView.state.doc.toString();
}

/**
 * Toggle markdown preview for a viewer.
 */
export function toggleMarkdownPreview({ editorEl, previewEl, toggleBtn, editorView, isPreview, storageKey }: MarkdownPreviewToggle): boolean {
  if (!isPreview) {
    // eslint-disable-next-line no-unsanitized/property -- sanitizeMarkdownHtml: the Markdown's HTML through DOMPurify (ui/markdown-html.ts)
    previewEl.innerHTML = sanitizeMarkdownHtml(markdownText(textInEditor(editorView)));
    editorEl.style.display = 'none';
    previewEl.style.display = 'block';
    toggleBtn.classList.add('active');
    toggleBtn.title = 'Back to editor';
    if (storageKey) localStorage.setItem(storageKey, 'true');
    return true;
  } else {
    previewEl.style.display = 'none';
    editorEl.style.display = '';
    toggleBtn.classList.remove('active');
    toggleBtn.title = 'Toggle markdown preview';
    if (storageKey) localStorage.setItem(storageKey, 'false');
    return false;
  }
}

/** The toolbar API createViewerToolbar returns: the DOM elements (null for a button that is off) and the setters. */
export interface ViewerToolbarApi {
  el: HTMLDivElement;
  titleEl: HTMLElement;
  pathEl: HTMLElement;
  previewBtn: HTMLButtonElement | null;
  wrapBtn: HTMLButtonElement | null;
  saveBtn: HTMLButtonElement | null;
  openExternalBtn: HTMLButtonElement | null;
  shareBtn: HTMLButtonElement | null;
  revealBtn: HTMLButtonElement | null;
  closeBtn: HTMLButtonElement | null;
  popOutBtn: HTMLButtonElement | null;
  fontSmallerBtn: HTMLButtonElement | null;
  fontLargerBtn: HTMLButtonElement | null;
  copyPathBtn: HTMLButtonElement | null;
  copyContentBtn: HTMLButtonElement | null;
  diffToggleBtn: HTMLButtonElement | null;
  findBtn: HTMLButtonElement | null;
  gotoLineBtn: HTMLButtonElement | null;
  dirtyEl: HTMLElement;
  // The values come from hosts and from main: shown as String() writes them, and as true or false.
  setTitle(text: unknown): void;
  setDirty(dirty: unknown): void;
  setPath(text: unknown): void;
  setPreviewMode(active: unknown): void;
  setWrapMode(active: unknown): void;
  flashSave(): void;
  flashCopyPath(): void;
  flashCopyContent(): void;
}

/** How each toolbar changes one of its buttons (setToolbarButton). */
const buttonSetters = new WeakMap<ViewerToolbarApi, (key: ViewerToolbarButton, change: ViewerToolbarButtonState) => void>();

/**
 * Change a button of `toolbar`: shown or not (display none), its title,
 * aria-label and aria-pressed. The viewer sets them here, not on the element:
 * the toolbar is a React tree that draws them. Not a member of the handle,
 * whose keys stay the ones the legacy toolbar had.
 */
export function setToolbarButton(toolbar: ViewerToolbarApi, key: ViewerToolbarButton, change: ViewerToolbarButtonState): void {
  buttonSetters.get(toolbar)?.(key, change);
}

/** The SVG of the buttons that take the app's own icons (empty for a button that is off). */
function toolbarIcons(opts: ViewerToolbarFlags): ViewerToolbarProps['icons'] {
  return {
    openExternal: opts.openExternal ? viewerActionIconSvg('fileOutput') : '',
    reveal: opts.reveal ? viewerActionIconSvg('folderOpen') : '',
    popOut: opts.popOut ? ICONS.popOut(14) : '',
  };
}

/** The file manager's name on this platform. */
function fileManagerName(opts: ViewerToolbarFlags): string {
  const platform = opts.reveal ? maybe(window.api)?.platform : undefined;
  if (platform === 'darwin') return 'Finder';
  return platform === 'win32' ? 'Explorer' : 'File Manager';
}

/** The toolbar's root, its state and the elements it rendered into. */
function mountToolbar(opts: ViewerToolbarFlags) {
  const el = document.createElement('div');
  el.className = 'viewer-toolbar';
  const refs = emptyViewerToolbarRefs();
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  const manager = fileManagerName(opts);
  const icons = toolbarIcons(opts);
  let state: ViewerToolbarState = initialViewerToolbarState();
  const render = (): void => {
    mountIsland(el, <ViewerToolbar flags={opts} state={state} refs={refs} isMac={isMac} manager={manager} icons={icons} />, { sync: true });
  };
  const update = (change: Partial<ViewerToolbarState>): void => {
    state = { ...state, ...change };
    render();
  };
  render();
  return { el, refs, update, state: (): ViewerToolbarState => state };
}

type ToolbarMount = ReturnType<typeof mountToolbar>;
type ToolbarSetters = Pick<ViewerToolbarApi, 'setTitle' | 'setDirty' | 'setPath' | 'setPreviewMode' | 'setWrapMode' | 'flashSave' | 'flashCopyPath' | 'flashCopyContent'>;

function toolbarSetters({ refs, update, state }: ToolbarMount): ToolbarSetters {
  const { previewBtn, wrapBtn, saveBtn, copyPathBtn, copyContentBtn } = refs;
  // A flash lasts `duration` ms; a second one while it lasts ends with the first's timer, as before.
  const flash = (key: keyof ViewerToolbarState['flash'], duration: number): void => {
    update({ flash: { ...state().flash, [key]: true } });
    setTimeout(() => update({ flash: { ...state().flash, [key]: false } }), duration);
  };
  return {
    setTitle(text) {
      update({ title: String(text) });
    },
    setDirty(dirty) {
      update({ dirty: !!dirty });
    },
    setPath(text) {
      update({ path: String(text) });
    },

    setPreviewMode(active) {
      if (!previewBtn) return;
      // The toggle's own title again, over one the viewer set (as the title was set on the element before).
      const rest = { ...state().buttons.previewBtn };
      delete rest.title;
      update({ preview: !!active, buttons: { ...state().buttons, previewBtn: rest } });
    },

    setWrapMode(active) {
      if (!wrapBtn) return;
      update({ wrap: !!active });
    },

    flashSave() {
      if (!saveBtn) return;
      flash('save', 1200);
    },

    flashCopyPath() {
      if (!copyPathBtn) return;
      flash('copyPath', 800);
    },

    flashCopyContent() {
      if (!copyContentBtn) return;
      flash('copyContent', 1200);
    },
  };
}

/**
 * Create a viewer toolbar.
 *
 * @param {Object} opts
 * @param {boolean} opts.copyPath     - Show copy-path button
 * @param {boolean} opts.copyContent  - Show copy-content button
 * @param {boolean} opts.preview      - Show preview toggle
 * @param {boolean} opts.wrap         - Show wrap toggle
 * @param {boolean} opts.find         - Show the find button (Cmd/Ctrl+F)
 * @param {boolean} opts.gotoLine     - Show the go-to-line button (Ctrl+G)
 * @param {boolean} opts.save         - Show save button
 * @param {boolean} opts.openExternal - Show open-in-default-app button
 * @param {boolean} opts.share        - Show share button
 * @param {boolean} opts.reveal       - Show reveal-in-file-manager button
 * @param {boolean} opts.fontSize     - Show the smaller / larger text buttons
 * @param {boolean} opts.popOut       - Show the open-in-a-window-of-its-own button
 * @param {boolean} opts.close        - Show close button
 * @param {boolean} opts.diffToggle   - Show diff mode toggle
 *
 * @returns {Object} toolbar API:
 *   .el           - The toolbar DOM element
 *   .titleEl      - Title span
 *   .pathEl       - Path span
 *   .previewBtn   - Preview button (or null)
 *   .wrapBtn      - Wrap button (or null)
 *   .saveBtn      - Save button (or null)
 *   .openExternalBtn - Open-in-default-app button (or null)
 *   .shareBtn     - Share button (or null)
 *   .revealBtn    - Reveal-in-file-manager button (or null)
 *   .fontSmallerBtn / .fontLargerBtn - Text size buttons (or null)
 *   .popOutBtn    - Open-in-a-window button (or null)
 *   .closeBtn     - Close button (or null)
 *   .copyPathBtn  - Copy path button (or null)
 *   .copyContentBtn - Copy content button (or null)
 *   .diffToggleBtn - Diff toggle button (or null)
 *   .setTitle(text)
 *   .setPath(text)
 *   .setPreviewMode(active)
 *   .setWrapMode(active)
 *   .setDirty(dirty)  - The title shows that there are unsaved changes
 *   .flashSave()
 *   .on(event, handler)  - Attach event handlers
 */
export function createViewerToolbar(opts: ViewerToolbarFlags = {}): ViewerToolbarApi {
  const mounted = mountToolbar(opts);
  const { el, refs, update, state } = mounted;
  const titleEl = present(refs.titleEl, 'title of the toolbar');
  const pathEl = present(refs.pathEl, 'path of the toolbar');
  const dirtyEl = present(refs.dirtyEl, 'mark of the toolbar');

  // API
  const toolbar: ViewerToolbarApi = {
    el,
    titleEl,
    pathEl,
    previewBtn: refs.previewBtn,
    wrapBtn: refs.wrapBtn,
    saveBtn: refs.saveBtn,
    openExternalBtn: refs.openExternalBtn,
    shareBtn: refs.shareBtn,
    revealBtn: refs.revealBtn,
    closeBtn: refs.closeBtn,
    popOutBtn: refs.popOutBtn,
    fontSmallerBtn: refs.fontSmallerBtn,
    fontLargerBtn: refs.fontLargerBtn,
    copyPathBtn: refs.copyPathBtn,
    copyContentBtn: refs.copyContentBtn,
    diffToggleBtn: refs.diffToggleBtn,
    findBtn: refs.findBtn,
    gotoLineBtn: refs.gotoLineBtn,
    dirtyEl,
    ...toolbarSetters(mounted),
  };

  buttonSetters.set(toolbar, (key, change) => {
    if (!refs[key]) return;
    update({ buttons: { ...state().buttons, [key]: { ...state().buttons[key], ...change } } });
  });
  return toolbar;
}

/** Prevent Chromium's default Cmd/Ctrl+S behavior (Save Page): what viewer-toolbar.js did when it loaded. */
export function installViewerToolbarKeys(): void {
  // Added when the page installs, before the sidebar bridge: this window only, as before.
  registerKeys({
    id: 'save-page-off',
    target: 'document',
    phase: 'bubble',
    windows: 'this',
    handler: (e) => {
      const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? e.metaKey : e.ctrlKey;
      if (e.key === 's' && mod && !e.shiftKey && !e.altKey) {
        e.preventDefault();
      }
    },
  });
}
