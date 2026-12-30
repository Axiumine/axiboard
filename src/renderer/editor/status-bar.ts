// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's status bar, as VS Code's: where the cursor is (Ln, Col) and
// what is selected, the indentation (Spaces: 2, Tab Size: 4), the line
// breaks (LF, CRLF), the encoding, the language. Each choice opens a menu: go
// to line, indent with spaces or tabs and convert the indentation, LF or
// CRLF, another language. On the left, the editor's preferences that show
// (whitespace, the minimap, sticky scroll) switch on and off for every editor.
import { showPanel } from '@codemirror/view';
import type { EditorView, Panel, ViewUpdate } from '@codemirror/view';
import { countColumn } from '@codemirror/state';
import type { EditorState } from '@codemirror/state';
import { showEditorMenu } from './menu';
import type { MenuItem } from './menu';
import { openGotoLine } from './find';
import { LANGUAGE_NAMES, languageByName, languageNameField, languageCompartment, setLanguageName } from './languages';
import { eolField, setEol, indentCompartment, indentationConfig, currentIndentation, convertIndentationChanges } from './indentation';
import type { IndentationSetting } from './indentation';
import { PREFS, readPref, togglePref, setPref } from './prefs';
import { lspStatus, languageServerOf } from './lsp-hook';
import type { LspStatus } from './lsp-hook';
import { effectsOf } from './effects';
import { vimMode } from './vim-hook';
import { pageProjectOpener } from '../app/page-vendors';
import { present } from '../../common/present';
import { textOr } from '../../common/unknown-values';
import { optionalApi } from '../state/optional-api';

const ICON = (body: string) => `<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">${body}</svg>`;

/** A preference switched from the status bar: a text or an icon. */
type BarToggle = { name: string; className: string } & ({ text: string; html?: undefined } | { html: string; text?: undefined });

/** The preferences switched from the status bar, in this order, when the editor has them. */
const BAR_TOGGLES: BarToggle[] = [
  { name: 'whitespace', className: 'cm-status-whitespace', text: '¶' },
  { name: 'minimap', className: 'cm-status-minimap', html: ICON('<path d="M2 2h12v12H2zm1 1v10h10V3z"/><path d="M4.5 4.5h5v1h-5zm0 2h7v1h-7zm0 2h4v1h-4zm0 2h6v1h-6z"/><path d="M10.5 6h2v4h-2z" opacity=".55"/>') },
  { name: 'stickyScroll', className: 'cm-status-sticky', html: ICON('<path d="M2 2h12v4H2z" opacity=".85"/><path d="M2 7.5h9v1H2zm2 2h8v1H4zm0 2h6v1H4zm-2 2h10v1H2z"/>') },
];

const canEdit = (state: EditorState) => !state.readOnly;

/** The status bar's text for the cursor and the selections. */
function cursorLabel(state: EditorState): string {
  const main = state.selection.main;
  const line = state.doc.lineAt(main.head);
  const col = countColumn(line.text.slice(0, main.head - line.from), state.tabSize) + 1;
  let label = `Ln ${line.number}, Col ${col}`;
  if (state.selection.ranges.length > 1) label += ` (${state.selection.ranges.length} selections)`;
  else if (!main.empty) label += ` (${main.to - main.from} selected)`;
  return label;
}

function indentLabel(state: EditorState): string {
  const { insertSpaces, size } = currentIndentation(state);
  return insertSpaces ? `Spaces: ${size}` : `Tab Size: ${size}`;
}

function indentMenu(view: EditorView): MenuItem[] {
  const now = currentIndentation(view.state);
  const set = (indentation: IndentationSetting) => view.dispatch({ effects: indentCompartment.reconfigure(indentationConfig(indentation)) });
  const convert = (indentation: IndentationSetting) => {
    set(indentation);
    const changes = convertIndentationChanges(view.state, indentation);
    if (changes.length) view.dispatch({ changes, userEvent: 'input.indent' });
  };
  return [
    ...[2, 4, 8].map((size) => ({ label: `Indent Using Spaces: ${size}`, checked: now.insertSpaces && now.size === size, run: () => set({ insertSpaces: true, size }) })),
    ...[2, 4, 8].map((size) => ({ label: `Indent Using Tabs: ${size}`, checked: !now.insertSpaces && now.size === size, run: () => set({ insertSpaces: false, size }) })),
    { sep: true },
    { label: 'Convert Indentation to Spaces', disabled: !canEdit(view.state), run: () => convert({ insertSpaces: true, size: now.size }) },
    { label: 'Convert Indentation to Tabs', disabled: !canEdit(view.state), run: () => convert({ insertSpaces: false, size: now.size }) },
  ];
}

function eolMenu(view: EditorView): MenuItem[] {
  const now = view.state.field(eolField);
  const set = (eol: string) => view.dispatch({ effects: setEol.of(eol) });
  return [
    { label: 'LF', hint: 'macOS and Linux', checked: now === '\n', disabled: !canEdit(view.state), run: () => set('\n') },
    { label: 'CRLF', hint: 'Windows', checked: now === '\r\n', disabled: !canEdit(view.state), run: () => set('\r\n') },
  ];
}

function languageMenu(view: EditorView): MenuItem[] {
  const now = view.state.field(languageNameField);
  return [...LANGUAGE_NAMES]
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({
      label: name,
      checked: name === now,
      run: () => view.dispatch({ effects: [languageCompartment.reconfigure(languageByName(name)), setLanguageName.of(name)] }),
    }));
}

/** The language server's label in the bar: its first language, and its state. */
function lspLabel(status: LspStatus | null | undefined): string {
  if (!status) return '';
  const [first] = textOr(status.label, 'Language server').split(/,| and /);
  const name = present(first, "the server's first language").trim();
  const suffix =
    (
      {
        starting: ' …',
        indexing: ' …',
        error: ' ⚠',
        'not-installed': ' (not installed)',
        off: ' (off)',
        'too-many': ' (paused)',
        elsewhere: '',
        stopped: ' (stopped)',
      } as Record<string, string | undefined>
    )[String(status.state)] ?? '';
  return `{ } ${name}${suffix}`;
}

function lspTitle(status: LspStatus | null | undefined): string {
  if (!status) return '';
  const what =
    (
      {
        ready: 'running',
        restarted: 'running',
        starting: 'starting',
        indexing: status.message || 'indexing',
        error: status.message || 'stopped with an error',
        'not-installed': `not installed: ${status.install || ''}`,
        off: 'off for this project (its Settings tab)',
        'too-many': 'not started: too many language servers are running',
        elsewhere: 'serving another editor of this file',
        stopped: status.message || 'stopped',
      } as Record<string, string | undefined>
    )[String(status.state)] || status.state;
  return `${status.label}: ${what}`;
}

/** Restarting the server that runs, or starting one that did not start or stopped. */
function startItems(status: LspStatus, link: { retry: () => unknown }): MenuItem[] {
  if (status.sessionId && optionalApi()?.lspRestart) return [{ label: 'Restart Language Server', run: () => window.api.lspRestart(status.sessionId) }];
  if (status.state === 'too-many' || status.state === 'stopped') return [{ label: 'Start Language Server', run: () => link.retry() }];
  return [];
}

/** The command that installs a server that is not there. */
function installItems(status: LspStatus): MenuItem[] {
  if (!status.install || status.state !== 'not-installed') return [];
  return [{ label: 'Copy Install Command', hint: status.command || '', run: () => window.api.writeClipboard(status.install) }];
}

/** The project's Settings, where its servers are, in a window that can open them. */
function projectItems({ projectId }: LspStatus): MenuItem[] {
  const openProject = pageProjectOpener();
  if (!projectId || typeof openProject !== 'function') return [];
  return [{ label: 'Project Language Servers…', run: () => openProject(projectId, { tab: 'settings' }) }];
}

function lspMenu(view: EditorView): MenuItem[] {
  const link = languageServerOf(view);
  if (!link?.status) return [];
  const { status } = link;
  return [...startItems(status, link), ...installItems(status), ...projectItems(status), { sep: true }, { label: 'Turn Language Servers Off', run: () => setPref('languageServers', false) }];
}

/** An item of the bar: `el`, with its class and its title, put in `dom`. */
function addItem<E extends HTMLElement>(dom: HTMLElement, el: E, className: string, title: string): E {
  el.className = `cm-status-item ${className}`;
  if (title) el.title = title;
  dom.appendChild(el);
  return el;
}

/** An item that only tells (a span). */
const span = (dom: HTMLElement, className: string, title: string): HTMLSpanElement => addItem(dom, document.createElement('span'), className, title);

/** An item that is clicked (a button). */
function button(dom: HTMLElement, className: string, title: string, onClick: (el: HTMLButtonElement) => void): HTMLButtonElement {
  const el = addItem(dom, document.createElement('button'), className, title);
  el.type = 'button';
  el.addEventListener('mousedown', (e) => e.preventDefault());
  el.addEventListener('click', () => onClick(el));
  return el;
}

/** The preferences' switches, on the left of the bar. */
function prefToggles(dom: HTMLElement): { name: string; el: HTMLButtonElement }[] {
  return BAR_TOGGLES.flatMap((toggle) => {
    const pref = PREFS.get(toggle.name);
    if (!pref) return [];
    const el = button(dom, `cm-status-toggle ${toggle.className}`, pref.label, () => togglePref(toggle.name));
    // eslint-disable-next-line no-unsanitized/property -- an icon written in BAR_TOGGLES above
    if (toggle.text === undefined) el.innerHTML = toggle.html;
    else el.textContent = toggle.text;
    return [{ name: toggle.name, el }];
  });
}

function statusBarPanel(view: EditorView): Panel {
  const dom = document.createElement('div');
  dom.className = 'cm-status-bar';
  const toggles = prefToggles(dom);
  const vim = span(dom, 'cm-status-vim', 'Vim mode');
  vim.hidden = true;
  const spacer = document.createElement('span');
  spacer.className = 'cm-status-spacer';
  dom.appendChild(spacer);
  const cursor = button(dom, 'cm-status-cursor', 'Go to Line (Ctrl+G)', () => openGotoLine(view));
  const indent = button(dom, 'cm-status-indent', 'Select Indentation', (el) => showEditorMenu(indentMenu(view), { anchor: el }, { onClose: () => view.focus() }));
  const eol = button(dom, 'cm-status-eol', 'Select End of Line Sequence', (el) => {
    if (canEdit(view.state)) showEditorMenu(eolMenu(view), { anchor: el }, { onClose: () => view.focus() });
  });
  const encoding = span(dom, 'cm-status-encoding', 'Encoding');
  const server = button(dom, 'cm-status-lsp', '', (el) => showEditorMenu(lspMenu(view), { anchor: el }, { onClose: () => view.focus() }));
  const language = button(dom, 'cm-status-language', 'Select Language Mode', (el) => showEditorMenu(languageMenu(view), { anchor: el }, { onClose: () => view.focus() }));

  function render(state: EditorState) {
    cursor.textContent = cursorLabel(state);
    indent.textContent = indentLabel(state);
    eol.textContent = state.field(eolField) === '\r\n' ? 'CRLF' : 'LF';
    eol.disabled = !canEdit(state);
    encoding.textContent = state.doc.sliceString(0, 1) === '﻿' ? 'UTF-8 with BOM' : 'UTF-8';
    language.textContent = state.field(languageNameField);
    const mode = state.field(vimMode, false);
    vim.hidden = !mode;
    vim.textContent = mode ? `-- ${mode} --` : '';
    const lsp = state.field(lspStatus, false);
    server.hidden = !lsp;
    server.textContent = lspLabel(lsp);
    server.title = lspTitle(lsp);
    server.dataset.state = lsp ? lsp.state || '' : '';
    for (const { name, el } of toggles) {
      const on = readPref(name);
      el.classList.toggle('on', on);
      el.setAttribute('aria-pressed', String(on));
    }
  }
  render(view.state);
  return {
    dom,
    top: false,
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.transactions.some((tr) => effectsOf(tr).length || tr.reconfigured)) render(update.state);
    },
  };
}

/** The status bar under the editor. */
const statusBar = showPanel.of(statusBarPanel);

export type { LspStatus };

export { statusBar, cursorLabel, indentLabel, lspLabel, lspTitle };
