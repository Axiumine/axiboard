// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a user does in a viewer panel: go to a line, step back and forth, find, wrap the lines and press its keys.
import { present } from '../../../common/present';
import { elementOf, nodeOf } from '../../ui/event-target';
import { editorGlobal, requireEditorGlobal } from '../../editor/factories';
import { pageEditor } from '../../app/page-vendors';
import { rememberPlace } from './history';
import type { ViewerPlace } from './history';
import type { ViewerEditorView } from './viewer-bridge';
import { IS_MAC_VIEWER, isTypingTarget, viewerFindKey } from './viewer-keys';
import { ViewerPreview } from './viewer-preview';

/** Cmd/Ctrl+S. */
function isSaveKey(e: KeyboardEvent): boolean {
  const mod = IS_MAC_VIEWER ? e.metaKey : e.ctrlKey;
  return mod && !e.shiftKey && !e.altKey && (e.key || '').toLowerCase() === 's';
}

export abstract class ViewerActions extends ViewerPreview {
  abstract _openLocation(filePath: string, at?: { line?: number; column?: number }): Promise<ViewerEditorView | null>;
  abstract _save(options?: { quiet?: boolean }): Promise<void>;

  /** Where the cursor is now: { filePath, line, column } (1-based). */
  _here(): (ViewerPlace & { line: number; column: number }) | null {
    if (!this.editorView || !this.filePath) return null;
    const state = this.editorView.state;
    const head = state.selection.main.head;
    const line = state.doc.lineAt(head);
    return { filePath: this.filePath, line: line.number, column: head - line.from + 1 };
  }

  /** Before a jump: here goes on the Back list, and Forward is forgotten. */
  _remember(): void {
    rememberPlace(this._history, this._here());
  }

  _step(from: ViewerPlace[], to: ViewerPlace[]): boolean {
    const place = from.pop();
    if (!place) return false;
    const here = this._here();
    if (here) to.push(here);
    void this._openLocation(place.filePath, place);
    return true;
  }

  goToLocation(line: number, column = 1): void {
    if (!this.editorView || !Number.isSafeInteger(line) || line < 1) return;
    const doc = this.editorView.state.doc;
    const target = doc.line(Math.min(line, doc.lines));
    const offset = Number.isSafeInteger(column) ? Math.max(0, Math.min(column - 1, target.length)) : 0;
    if (this.previewMode) this._setPreview(false);
    this.editorView.dispatch({ selection: { anchor: target.from + offset }, scrollIntoView: true });
  }

  /** Select `length` characters at a 1-based line and 0-based column, centred in view (a search match). */
  selectRange(line: number, column: number, length: number): void {
    if (!this.editorView || !Number.isSafeInteger(line) || line < 1) return;
    if (this.previewMode) this._setPreview(false);
    const doc = this.editorView.state.doc;
    const target = doc.line(Math.min(line, doc.lines));
    const from = target.from + Math.max(0, Math.min(column || 0, target.length));
    const to = Math.min(target.to, from + Math.max(0, length || 0));
    const view = pageEditor()?.CMEditorView;
    const effects = view?.scrollIntoView ? [view.scrollIntoView(from, { y: 'center' })] : [];
    this.editorView.dispatch({ selection: { anchor: from, head: to }, effects, scrollIntoView: !effects.length });
  }

  /** Whether this viewer is on screen with a text or a preview in it. */
  isShown(): boolean {
    return this.container.isConnected && this.container.getClientRects().length > 0 && !!this.filePath;
  }

  /** Cmd/Ctrl+F: the find bar of the editor, or of the preview while a Markdown or JSON preview is shown. */
  openFind({ replace = false }: { replace?: boolean } = {}): boolean {
    if (this._isMedia()) return false;
    if (this.previewMode) {
      if (!replace && this._canFindInPreview()) {
        this._previewFind().open();
        return true;
      }
      this._setPreview(false);
    }
    if (!this.editorView || !editorGlobal('cmOpenSearch')) return false;
    return requireEditorGlobal('cmOpenSearch')(this.editorView, { replace });
  }

  /** One of the editor's keys (viewerFindKey), pressed outside its text: true when it did something. */
  runFindKey(action: string, event: KeyboardEvent): boolean {
    if (this.previewMode) {
      const done = this._findKeyInPreview(action);
      if (done !== null) return done;
    }
    if (!this.editorView) return false;
    if (action === 'find' || action === 'replace') return this.openFind({ replace: action === 'replace' });
    return !!(editorGlobal('cmRunEditorKeys') && requireEditorGlobal('cmRunEditorKeys')(this.editorView, event));
  }

  /** A find key over the preview; null when it goes on in the source, shown now. */
  _findKeyInPreview(action: string): boolean | null {
    if (action === 'find' || action === 'replace') return this.openFind({ replace: action === 'replace' });
    if ((action === 'next' || action === 'previous') && this._canFindInPreview()) {
      this._previewFind().findNext(action === 'next' ? 1 : -1);
      return true;
    }
    if (action !== 'gotoLine' && action !== 'symbol') return false;
    this._setPreview(false);
    return null;
  }

  /** Whether a key pressed in the panel is the panel's: not one the editor, a bar or a field takes. */
  _takesKey(e: KeyboardEvent): boolean {
    if (e.defaultPrevented) return false;
    if (this.editorView && this.editorView.dom.contains(nodeOf(e.target))) return false;
    if (elementOf(e.target)?.closest('.terminal-search-bar, .cm-symbol-picker, .viewer-conflict-bar')) return false;
    return !isTypingTarget(e.target);
  }

  /** Keys on the toolbar or the preview (the editor and its bars take their own). */
  _onKeyDown(e: KeyboardEvent): void {
    if (!this._takesKey(e)) return;
    if (isSaveKey(e) && (this.editorView || this._document)) {
      e.preventDefault();
      void this._save();
      return;
    }
    const action = viewerFindKey(e);
    if (action && this.runFindKey(action, e)) e.preventDefault();
  }

  _toggleWrap(): void {
    if (!this.editorView || !this.editorView._wrapCompartment) return;
    this.wrapMode = !this.wrapMode;
    this._applyWrap();
  }

  /** Line wrapping as `wrapMode` says, in the editor and on the toolbar. */
  _applyWrap(): void {
    this.toolbar.setWrapMode(this.wrapMode);
    if (!this.editorView || !this.editorView._wrapCompartment) return;
    this.editorView.dispatch({
      effects: this.editorView._wrapCompartment.reconfigure(this.wrapMode ? present(pageEditor()?.CMEditorView, 'CodeMirror view').lineWrapping : []),
    });
  }
}
