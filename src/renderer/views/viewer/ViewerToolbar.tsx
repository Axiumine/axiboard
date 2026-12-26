// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The viewer toolbar's markup (viewer-toolbar.js, createViewerToolbar) as a
// React component: the title, the dirty dot and the path, then the row of
// buttons the options ask for, in the order the legacy toolbar had, with the
// same classes, titles, aria-labels and SVG (set as innerHTML, as the legacy
// did). It renders INTO the toolbar's root element (a div with the class
// viewer-toolbar, made by createViewerToolbar in viewer-toolbar.tsx), so there
// is no wrapper. The handle's setters change its state and render it again
// (createViewerToolbar), and callers append to the controls row (the window pin).
import * as React from 'react';
import { usePainter } from '../../theme/react';

const SAVE_ICON = '<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 448 512" width="14" height="14" xmlns="http://www.w3.org/2000/svg"><path d="M433.941 129.941l-83.882-83.882A48 48 0 0 0 316.118 32H48C21.49 32 0 53.49 0 80v352c0 26.51 21.49 48 48 48h352c26.51 0 48-21.49 48-48V163.882a48 48 0 0 0-14.059-33.941zM272 80v80H144V80h128zm122 352H54a6 6 0 0 1-6-6V86a6 6 0 0 1 6-6h42v104c0 13.255 10.745 24 24 24h176c13.255 0 24-10.745 24-24V83.882l78.243 78.243a6 6 0 0 1 1.757 4.243V426a6 6 0 0 1-6 6zM224 232c-48.523 0-88 39.477-88 88s39.477 88 88 88 88-39.477 88-88-39.477-88-88-88zm0 128c-22.056 0-40-17.944-40-40s17.944-40 40-40 40 17.944 40 40-17.944 40-40 40z"></path></svg>';
const WRAP_ICON = '<svg stroke="currentColor" fill="none" stroke-width="2" viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round" width="14" height="14" xmlns="http://www.w3.org/2000/svg"><path d="M4 6l16 0"></path><path d="M4 18l5 0"></path><path d="M4 12h13a3 3 0 0 1 0 6h-4l2 -2m0 4l-2 -2"></path></svg>';
const COPY_ICON = '<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 24 24" width="14" height="14" xmlns="http://www.w3.org/2000/svg"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"></path></svg>';
const PREVIEW_ICON = '<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 24 24" width="14" height="14" xmlns="http://www.w3.org/2000/svg"><path fill="none" d="M0 0h24v24H0z"></path><path d="M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2V5a2 2 0 0 0-2-2zm0 16H5V7h14v12zm-5.5-6c0 .83-.67 1.5-1.5 1.5s-1.5-.67-1.5-1.5.67-1.5 1.5-1.5 1.5.67 1.5 1.5zM12 9c-2.73 0-5.06 1.66-6 4 .94 2.34 3.27 4 6 4s5.06-1.66 6-4c-.94-2.34-3.27-4-6-4zm0 6.5a2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 1 0 5z"></path></svg>';
const GOTO_LINE_ICON = '<svg stroke="currentColor" fill="none" stroke-width="2" viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round" width="14" height="14" xmlns="http://www.w3.org/2000/svg"><path d="M14 2v4a2 2 0 0 0 2 2h4"></path><path d="M4.268 21a2 2 0 0 0 1.727 1H18a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v3"></path><path d="m9 18-1.5-1.5"></path><circle cx="5" cy="14" r="3"></circle><g stroke="currentColor" stroke-width="1" text-anchor="middle" font-family="monospace" font-size="8"><text x="10" y="10">1</text><text x="14" y="18">2</text></g></svg>';
const FIND_ICON = '<svg stroke="currentColor" fill="none" stroke-width="2" viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round" width="14" height="14" xmlns="http://www.w3.org/2000/svg"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>';
const SHARE_ICON = '<svg stroke="currentColor" fill="none" stroke-width="2" viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round" width="14" height="14" xmlns="http://www.w3.org/2000/svg"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"></path><path d="M16 6l-4-4-4 4"></path><path d="M12 2v13"></path></svg>';
// A− and A+: the letter A with a minus or a plus beside it.
const FONT_SMALLER_ICON = '<svg stroke="currentColor" fill="none" stroke-width="2" viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round" width="14" height="14" xmlns="http://www.w3.org/2000/svg"><path d="M2 19 7.5 5h1L14 19"/><path d="M4.4 13.5h7.2"/><path d="M16 12h6"/></svg>';

const FONT_LARGER_ICON = '<svg stroke="currentColor" fill="none" stroke-width="2" viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round" width="14" height="14" xmlns="http://www.w3.org/2000/svg"><path d="M2 19 7.5 5h1L14 19"/><path d="M4.4 13.5h7.2"/><path d="M16 12h6"/><path d="M19 9v6"/></svg>';
const CLOSE_ICON = '<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" width="14" height="14" xmlns="http://www.w3.org/2000/svg"><path d="M400 145.49 366.51 112 256 222.51 145.49 112 112 145.49 222.51 256 112 366.51 145.49 400 256 289.49 366.51 400 400 366.51 289.49 256 400 145.49z"></path></svg>';

/** The flags createViewerToolbar takes: which buttons the toolbar has. */
export interface ViewerToolbarFlags {
  copyPath?: boolean;
  copyContent?: boolean;
  preview?: boolean;
  wrap?: boolean;
  find?: boolean;
  gotoLine?: boolean;
  save?: boolean;
  openExternal?: boolean;
  share?: boolean;
  reveal?: boolean;
  fontSize?: boolean;
  popOut?: boolean;
  close?: boolean;
  diffToggle?: boolean;
}

/** The elements of the toolbar, filled while it renders (a ref callback each). */
export interface ViewerToolbarRefs {
  infoEl: HTMLElement | null;
  titleEl: HTMLElement | null;
  dirtyEl: HTMLElement | null;
  pathEl: HTMLElement | null;
  controlsEl: HTMLElement | null;
  copyPathBtn: HTMLButtonElement | null;
  diffToggleBtn: HTMLButtonElement | null;
  fontSmallerBtn: HTMLButtonElement | null;
  fontLargerBtn: HTMLButtonElement | null;
  previewBtn: HTMLButtonElement | null;
  copyContentBtn: HTMLButtonElement | null;
  wrapBtn: HTMLButtonElement | null;
  findBtn: HTMLButtonElement | null;
  gotoLineBtn: HTMLButtonElement | null;
  saveBtn: HTMLButtonElement | null;
  openExternalBtn: HTMLButtonElement | null;
  shareBtn: HTMLButtonElement | null;
  revealBtn: HTMLButtonElement | null;
  popOutBtn: HTMLButtonElement | null;
  closeBtn: HTMLButtonElement | null;
}

/** What the handle's setters change: the title, the path, the dirty dot, the toggles and the flashes. */
export interface ViewerToolbarState {
  title: string;
  path: string;
  dirty: boolean;
  /** The preview toggle is on (null: never set, the button as first drawn). */
  preview: boolean | null;
  wrap: boolean;
  /** The buttons flashing now (flashButtonText: a green flash for an icon button, else a text in place of the icon). */
  flash: { save: boolean; copyPath: boolean; copyContent: boolean };
  /** What the viewer changed on a button (setButton): shown or not, its title, aria-label and aria-pressed. */
  buttons: Partial<Record<ViewerToolbarButton, ViewerToolbarButtonState>>;
}

/** A button's state the viewer sets (ViewerToolbarApi.setButton); a field left out keeps the button as drawn. */
export interface ViewerToolbarButtonState {
  /** display: none. */
  hidden?: boolean;
  title?: string;
  label?: string;
  pressed?: boolean;
  disabled?: boolean;
}

/** The state of a toolbar just made. */
export function initialViewerToolbarState(): ViewerToolbarState {
  return { title: '', path: '', dirty: false, preview: null, wrap: false, flash: { save: false, copyPath: false, copyContent: false }, buttons: {} };
}

/** The look of an icon button while it flashes (flashButtonText). */
const FLASH_STYLE: React.CSSProperties = { color: '#3ecf5a', borderColor: 'rgba(62,207,90,0.4)' };

export interface ViewerToolbarProps {
  flags: ViewerToolbarFlags;
  state?: ViewerToolbarState;
  refs: ViewerToolbarRefs;
  /** Cmd+F or Ctrl+F in the find button's title (navigator.platform, read by the caller). */
  isMac: boolean;
  /** The file manager's name in the reveal button's title. */
  manager: string;
  /** The SVG of the buttons that take the app's own icons (empty for a button that is off). */
  icons: { openExternal: string; reveal: string; popOut: string };
}

export type ViewerToolbarButton = ButtonKey;
type ButtonKey = 'copyPathBtn' | 'diffToggleBtn' | 'fontSmallerBtn' | 'fontLargerBtn' | 'previewBtn' | 'copyContentBtn'
  | 'wrapBtn' | 'findBtn' | 'gotoLineBtn' | 'saveBtn' | 'openExternalBtn' | 'shareBtn' | 'revealBtn' | 'popOutBtn' | 'closeBtn';

const html = (markup: string) => ({ __html: markup });
const refSetter = (refs: ViewerToolbarRefs) => <K extends keyof ViewerToolbarRefs>(key: K) => (node: ViewerToolbarRefs[K]): void => { refs[key] = node; };

/** The attributes the viewer set on a button (setButton) over the ones it is drawn with. */
const buttonProps = (state: ViewerToolbarState, refs: ViewerToolbarRefs) =>
  (key: ButtonKey, drawn: { title?: string; label?: string; style?: React.CSSProperties } = {}) => {
    const changed = state.buttons[key] || {};
    const style = changed.hidden === undefined ? drawn.style : { ...drawn.style, display: changed.hidden ? 'none' : '' };
    return {
      ref: refSetter(refs)(key) as (node: HTMLButtonElement | null) => void,
      title: changed.title ?? drawn.title,
      'aria-label': changed.label ?? drawn.label,
      'aria-pressed': changed.pressed === undefined ? undefined : changed.pressed,
      disabled: changed.disabled,
      style,
    };
  };

type PartProps = Readonly<{
  flags: ViewerToolbarFlags;
  state: ViewerToolbarState;
  button: ReturnType<typeof buttonProps>;
  painter: ReturnType<typeof usePainter>;
}>;

/** The title, the dirty dot, the path and Copy path. */
function ToolbarInfo({ flags, state, refs, button }: Readonly<{ flags: ViewerToolbarFlags; state: ViewerToolbarState; refs: ViewerToolbarRefs; button: ReturnType<typeof buttonProps> }>) {
  const set = refSetter(refs);
  return (
    <div className="viewer-toolbar-info" ref={set('infoEl')}>
      <span className="viewer-toolbar-title" ref={set('titleEl')}>{state.title}</span>
      {/* A dot after the title while there are unsaved changes, as an editor tab has. */}
      <span className="viewer-toolbar-dirty" title="Unsaved changes" aria-label="Unsaved changes" hidden={!state.dirty} ref={set('dirtyEl')}>●</span>
      <span className="viewer-toolbar-path" ref={set('pathEl')}>{state.path}</span>
      {flags.copyPath && (state.flash.copyPath
        // Not an icon button: a check mark in place of the icon while it flashes.
        ? <button className="viewer-toolbar-copy-path" {...button('copyPathBtn', { title: 'Copy file path' })}>✓</button>
        : <button className="viewer-toolbar-copy-path" dangerouslySetInnerHTML={html(COPY_ICON)} {...button('copyPathBtn', { title: 'Copy file path' })} />
      )}
    </div>
  );
}

/** What changes how the text is shown: the diff toggle, the text size, preview, copy and wrap. */
function ViewButtons({ flags, state, button, painter }: PartProps) {
  const fontSmaller = 'Smaller text';
  const fontLarger = 'Larger text';
  return (
    <>
      {flags.diffToggle && <button className="fp-toolbar-btn" {...button('diffToggleBtn', { style: { display: 'none' } })} />}
      {/* Just before the preview toggle, so they sit beside what they change. */}
      {flags.fontSize && (
        <>
          <button className="fp-toolbar-btn fp-icon-btn" dangerouslySetInnerHTML={html(FONT_SMALLER_ICON)} {...button('fontSmallerBtn', { title: fontSmaller, label: fontSmaller })} />
          <button className="fp-toolbar-btn fp-icon-btn" dangerouslySetInnerHTML={html(FONT_LARGER_ICON)} {...button('fontLargerBtn', { title: fontLarger, label: fontLarger })} />
        </>
      )}
      {flags.preview && (
        <button
          className={state.preview ? 'fp-toolbar-btn fp-icon-btn active' : 'fp-toolbar-btn fp-icon-btn'}
          dangerouslySetInnerHTML={html(PREVIEW_ICON)}
          {...button('previewBtn', { title: state.preview ? 'Back to editor' : 'Toggle markdown preview' })}
        />
      )}
      {flags.copyContent && (
        <button className="fp-toolbar-btn fp-icon-btn" dangerouslySetInnerHTML={html(COPY_ICON)} {...button('copyContentBtn', { title: 'Copy raw content', style: state.flash.copyContent ? painter.style(FLASH_STYLE) : undefined })} />
      )}
      {flags.wrap && (
        <button className={state.wrap ? 'fp-toolbar-btn fp-icon-btn active' : 'fp-toolbar-btn fp-icon-btn'} dangerouslySetInnerHTML={html(WRAP_ICON)} {...button('wrapBtn', { title: 'Toggle line wrapping' })} />
      )}
    </>
  );
}

/** Find, go to line and save. */
function EditButtons({ flags, state, button, painter, isMac }: PartProps & Readonly<{ isMac: boolean }>) {
  return (
    <>
      {flags.find && (
        <button className="fp-toolbar-btn fp-icon-btn" dangerouslySetInnerHTML={html(FIND_ICON)} {...button('findBtn', { title: `Find and replace (${isMac ? 'Cmd+F' : 'Ctrl+F'})`, label: 'Find and replace' })} />
      )}
      {flags.gotoLine && (
        <button className="fp-toolbar-btn fp-icon-btn" dangerouslySetInnerHTML={html(GOTO_LINE_ICON)} {...button('gotoLineBtn', { title: 'Go to line (Ctrl+G)', label: 'Go to line' })} />
      )}
      {flags.save && (
        <button className="fp-toolbar-btn fp-save-btn fp-icon-btn" dangerouslySetInnerHTML={html(SAVE_ICON)} {...button('saveBtn', { title: 'Save changes', style: state.flash.save ? painter.style(FLASH_STYLE) : undefined })} />
      )}
    </>
  );
}

/** What takes the file elsewhere (the default app, share, the file manager, a window), then Close. */
function FileButtons({ flags, button, manager, icons }: Readonly<{ flags: ViewerToolbarFlags; button: ReturnType<typeof buttonProps>; manager: string; icons: ViewerToolbarProps['icons'] }>) {
  const openExternal = 'Open in default app';
  const reveal = 'Reveal in ' + manager;
  const popOut = 'Open in a window of its own';
  return (
    <>
      {flags.openExternal && (
        <button className="fp-toolbar-btn fp-icon-btn" dangerouslySetInnerHTML={html(icons.openExternal)} {...button('openExternalBtn', { title: openExternal, label: openExternal })} />
      )}
      {flags.share && (
        <button className="fp-toolbar-btn fp-icon-btn" dangerouslySetInnerHTML={html(SHARE_ICON)} {...button('shareBtn', { title: 'Share', label: 'Share' })} />
      )}
      {flags.reveal && (
        <button className="fp-toolbar-btn fp-icon-btn" dangerouslySetInnerHTML={html(icons.reveal)} {...button('revealBtn', { title: reveal, label: reveal })} />
      )}
      {flags.popOut && (
        <button className="fp-toolbar-btn fp-icon-btn" dangerouslySetInnerHTML={html(icons.popOut)} {...button('popOutBtn', { title: popOut, label: popOut })} />
      )}
      {flags.close && (
        <button className="fp-toolbar-btn fp-close-btn fp-icon-btn" dangerouslySetInnerHTML={html(CLOSE_ICON)} {...button('closeBtn', { title: 'Close panel' })} />
      )}
    </>
  );
}

/** The toolbar's content: the info block, then the controls row. */
export function ViewerToolbar({ flags, state = initialViewerToolbarState(), refs, isMac, manager, icons }: ViewerToolbarProps): React.ReactElement {
  const painter = usePainter();
  const button = buttonProps(state, refs);
  const parts = { flags, state, button, painter };
  return (
    <>
      <ToolbarInfo flags={flags} state={state} refs={refs} button={button} />
      <div className="viewer-toolbar-controls" ref={refSetter(refs)('controlsEl')}>
        <ViewButtons {...parts} />
        <EditButtons {...parts} isMac={isMac} />
        <FileButtons flags={flags} button={button} manager={manager} icons={icons} />
      </div>
    </>
  );
}

/** A blank refs object for a toolbar to fill. */
export function emptyViewerToolbarRefs(): ViewerToolbarRefs {
  return {
    infoEl: null, titleEl: null, dirtyEl: null, pathEl: null, controlsEl: null,
    copyPathBtn: null, diffToggleBtn: null, fontSmallerBtn: null, fontLargerBtn: null, previewBtn: null,
    copyContentBtn: null, wrapBtn: null, findBtn: null, gotoLineBtn: null, saveBtn: null,
    openExternalBtn: null, shareBtn: null, revealBtn: null, popOutBtn: null, closeBtn: null,
  };
}
