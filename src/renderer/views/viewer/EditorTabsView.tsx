// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor tabs' markup (editor-tabs.ts, EditorTabs) as a React tree: the
// bar of tabs over the body that holds one slot per file's viewer. EditorTabs
// renders it through a portal at the end of its host (the root sits on an
// element outside the page), so the page has the same elements it had:
//
//   <div class="editor-tabs">
//     <div class="editor-tab-bar" role="tablist" aria-label="Open files">…tabs</div>
//     <div class="editor-tab-body"><div class="ws-editor-empty">…</div>…slots</div>
//   </div>
//
// The rows of the bar are a snapshot EditorTabs takes when it renders; each
// tab keeps its element from one render to the next (its key is the tab's
// own), so the focus and the bar's scroll stay where they were. A slot (div.ws-editor-panel) is made once for a
// file and never moves: its viewer (CodeMirror, frames) lives in it until the
// tab goes.
import type { KeyboardEvent, MouseEvent, ReactElement } from 'react';
import type { EditorSyntax, EditorTab, EditorTabPanel } from './editor-tabs';
import { htmlElement } from '../../ui/html-element';

// What a tab says of its file's syntax check (a .env file's): a green check
// when the syntax is valid, a yellow triangle with a black exclamation mark
// when it is not. A file without a check shows nothing.
export const EDITOR_TAB_VALID_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export const EDITOR_TAB_INVALID_ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 1.6L15 14H1z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6v4" stroke="#000" stroke-width="1.7" stroke-linecap="round"/><circle cx="8" cy="12" r="1" fill="#000"/></svg>';

/** The "s" of `count` things. */
const plural = (count: number): string => (count === 1 ? '' : 's');

/** The title of a syntax check's mark. */
export function editorTabSyntaxTitle(syntax: EditorSyntax): string {
  if (syntax.errors) return `${syntax.errors} syntax error${plural(syntax.errors)}: ${syntax.first}`;
  const warnings = syntax.warnings ? ` (${syntax.warnings} warning${plural(syntax.warnings)})` : '';
  return `Valid syntax${warnings}`;
}

/** The mark of a file's syntax check in its tab. */
export function EditorTabSyntax({ syntax }: Readonly<{ syntax: EditorSyntax }>): ReactElement {
  const valid = !syntax.errors;
  const title = editorTabSyntaxTitle(syntax);
  return <span className={`editor-tab-syntax ${valid ? 'valid' : 'invalid'}`} title={title} role="img" aria-label={title} dangerouslySetInnerHTML={{ __html: valid ? EDITOR_TAB_VALID_ICON : EDITOR_TAB_INVALID_ICON }} />;
}

/** A tab of the bar as it was when the bar was rendered. */
export interface EditorTabRow<P extends EditorTabPanel = EditorTabPanel> {
  tab: EditorTab<P>;
  label: string;
  active: boolean;
  dirty: boolean;
  /** The file's icon (fileIconHtml), empty without one. */
  icon: string;
  /** The tab's key: its own, the same at every render of the bar. */
  key: number;
  /** The pin's icon (ICONS.pin), for a pinned tab. */
  pinIcon: string;
  /** The syntax check of a tab whose file is read, else null. */
  syntax: EditorSyntax | null;
}

/** A file's viewer slot in the body. */
export interface EditorTabSlot<P extends EditorTabPanel = EditorTabPanel> {
  tab: EditorTab<P>;
  /** Made once per slot: the slot's key. */
  key: number;
  hidden: boolean;
}

export interface EditorTabsModel<P extends EditorTabPanel = EditorTabPanel> {
  /** The EditorTabs' number (editor-tabs-N on its tabs). */
  id: number;
  /** The tabs of the bar; null before the first render (the bar has no hidden attribute yet). */
  rows: EditorTabRow<P>[] | null;
  emptyHidden: boolean;
  slots: EditorTabSlot<P>[];
}

export interface EditorTabsHandlers<P extends EditorTabPanel = EditorTabPanel> {
  select(tab: EditorTab<P>): void;
  close(tab: EditorTab<P>): void;
  menu(tab: EditorTab<P>, at: { x: number; y: number } | { anchor: HTMLElement }): void;
  /** The elements EditorTabs keeps (el, bar, body, emptyEl). */
  part(name: 'el' | 'bar' | 'body' | 'emptyEl', element: HTMLElement | null): void;
  /** A slot's element, once it is in the page (never called with null). */
  slot(tab: EditorTab<P>, element: HTMLElement): void;
}

/** The keyboard's way to a context menu. */
const isMenuKey = (event: KeyboardEvent): boolean => event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');

/** The keys on a tab: its menu, open, close and the arrows to its neighbours. */
function tabKeyDown<P extends EditorTabPanel>(tab: EditorTab<P>, handlers: EditorTabsHandlers<P>) {
  return (event: KeyboardEvent<HTMLDivElement>): void => {
    const element = event.currentTarget;
    if (event.target !== element) return;
    if (isMenuKey(event)) {
      event.preventDefault();
      handlers.menu(tab, { anchor: element });
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      handlers.select(tab);
    } else if (event.key === 'Delete') {
      event.preventDefault();
      handlers.close(tab);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      htmlElement(element.previousElementSibling)?.focus();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      htmlElement(element.nextElementSibling)?.focus();
    }
  };
}

function TabElement<P extends EditorTabPanel>({ row, id, handlers }: Readonly<{ row: EditorTabRow<P>; id: number; handlers: EditorTabsHandlers<P> }>): ReactElement {
  const { tab, label, active, dirty } = row;
  const className = `editor-tab editor-tabs-${id}${active ? ' active' : ''}${dirty ? ' dirty' : ''}${tab.pinned ? ' pinned' : ''}`;
  return (
    <div
      className={className}
      role="tab"
      aria-selected={active}
      tabIndex={0}
      title={dirty ? `${tab.path}\nUnsaved changes` : tab.path}
      onClick={() => handlers.select(tab)}
      // The middle button closes, and does not start the browser's scrolling.
      onMouseDown={(event: MouseEvent) => {
        if (event.button === 1) event.preventDefault();
      }}
      onAuxClick={(event: MouseEvent) => {
        if (event.button !== 1) return;
        event.preventDefault();
        handlers.close(tab);
      }}
      onContextMenu={(event: MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        handlers.menu(tab, { x: event.clientX, y: event.clientY });
      }}
      onKeyDown={tabKeyDown(tab, handlers)}
    >
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG, chosen by the file's name, which is not in it */}
      <span className="editor-tab-icon" dangerouslySetInnerHTML={{ __html: row.icon }} />
      <span className="editor-tab-label">{label}</span>
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (ICONS.pin) */}
      {tab.pinned && <span className="editor-tab-pin" title="Pinned" role="img" aria-label="Pinned" dangerouslySetInnerHTML={{ __html: row.pinIcon }} />}
      {row.syntax && <EditorTabSyntax syntax={row.syntax} />}
      <button
        type="button"
        className="editor-tab-close"
        title={dirty ? 'Close (unsaved changes)' : 'Close'}
        aria-label={`Close ${label}`}
        onClick={(event: MouseEvent) => {
          event.stopPropagation();
          handlers.close(tab);
        }}
      />
    </div>
  );
}

/** The editor tabs: the bar, the empty message and the viewers' slots. */
export function EditorTabsView<P extends EditorTabPanel>({ model, handlers }: Readonly<{ model: EditorTabsModel<P>; handlers: EditorTabsHandlers<P> }>): ReactElement {
  const { rows } = model;
  return (
    <div className="editor-tabs" ref={(el) => handlers.part('el', el)}>
      <div className="editor-tab-bar" role="tablist" aria-label="Open files" hidden={rows ? !rows.length : undefined} ref={(el) => handlers.part('bar', el)}>
        {(rows || []).map((row) => (
          <TabElement key={row.key} row={row} id={model.id} handlers={handlers} />
        ))}
      </div>
      <div className="editor-tab-body" ref={(el) => handlers.part('body', el)}>
        <div className="ws-editor-empty" hidden={model.emptyHidden} ref={(el) => handlers.part('emptyEl', el)}>
          Pick a file to read or edit it here.
        </div>
        {model.slots.map((slot) => (
          <div
            key={slot.key}
            className="ws-editor-panel editor-tab-panel"
            hidden={slot.hidden}
            ref={(el) => {
              if (el) handlers.slot(slot.tab, el);
            }}
          />
        ))}
      </div>
    </div>
  );
}
