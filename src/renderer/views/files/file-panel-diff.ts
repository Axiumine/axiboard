// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diffs the MCP bridge sends to the session file panel: the panel's own
// merge view, with accept and reject, in the files' place until it is answered
// or closed.
import { eolChosenArgs, eolChosenFields } from '../../editor/factories';
import { alertOnTarget } from '../../ui/overlay-target';
import { confirmDestructive } from '../../ui/form-dialog';
import { present } from '../../../common/present';
import { messageOf } from '../../../common/unknown-values';
import type { FileSaveAnswer } from '../../../common/ipc/types';
import type { McpDiffData } from '../../../common/ipc/files-answers';
import type { DiffView } from './file-panel-page';
import { hidePanel, paintShell, showPanel, view } from './file-panel-skeleton';
import { api, basename, calls, currentPanel, diffMode, filePanelState, getSessionState, switchDiffMode } from './file-panel-store';
import type { DiffCurrent, SessionState } from './file-panel-types';

/** The text of a diff the way the user edited it: the editable side of a side by side view, or the unified one. */
function editedDiffText(tab: DiffCurrent): string | null {
  if (!tab.editorView) return null;
  if (tab._diffMode === 'inline') return calls().page.diffEditorText(tab.editorView);
  if (tab.editorView.b) return calls().page.diffEditorText(tab.editorView.b);
  return null;
}

/** What a save of the diff writes, and where. */
interface DiffSave {
  state: SessionState;
  tab: DiffCurrent;
  content: string;
}

/** The diff shown in the panel, when it has a file and a text to save. */
function diffToSave(): DiffSave | null {
  const state = currentPanel.sessionId ? getSessionState(currentPanel.sessionId) : null;
  const tab = state?.currentTab;
  if (!state || tab?.type !== 'diff' || !tab.filePath) return null;
  const content = editedDiffText(tab);
  return content == null ? null : { state, tab, content };
}

/** One write of the text, only over the file that has `version`; over whatever is there without one. */
async function writeDiff({ tab, content }: DiffSave, version: string | undefined): Promise<FileSaveAnswer | null | undefined> {
  const options = { ...(version ? { expectedVersion: version } : {}), ...eolChosenFields(tab.editorView) };
  try {
    return await api().saveFileForPanel(tab.filePath, content, ...(Object.keys(options).length ? [options] : []));
  } catch (err) {
    return { ok: false, error: messageOf(err) };
  }
}

const CHANGED_SINCE = 'The file changed on disk after this change was proposed, perhaps by an agent. Saving puts this text in its place, and what changed on disk is lost.';

/** Writes over the file that was read; one changed since only after a yes. Null: nothing is to be written. */
async function saveOverRead(edited: DiffSave): Promise<FileSaveAnswer | null | undefined> {
  let result = await writeDiff(edited, edited.tab.version);
  while (result?.code === 'CHANGED') {
    // A diff answered or closed while the question was up is not saved any more.
    if (!(await confirmDestructive(CHANGED_SINCE)) || edited.state.currentTab !== edited.tab) return null;
    result = await writeDiff(edited, result.version);
  }
  return result ?? { ok: false };
}

export async function handleDiffSave(): Promise<void> {
  const edited = diffToSave();
  if (!edited) return;

  const result = await saveOverRead(edited);
  if (result === null) return;
  // A save that did not happen says so and why: the edited text stays in the diff.
  if (!result?.ok) {
    alertOnTarget(result?.error || 'Could not save the file.');
    return;
  }
  // The next save is held to what was just written.
  edited.tab.version = result.version;
  const btn = view.diffToolbar?.querySelector<HTMLElement>('.fp-save-btn');
  if (btn) calls().page.flashButtonText(btn, 'Saved!');
}

export function handleDiffModeToggle(): void {
  switchDiffMode();
  paintShell();

  const current = currentPanel.sessionId;
  if (!current) return;
  const tab = getSessionState(current).currentTab;
  if (tab?.type !== 'diff') return;
  if (tab.editorView) {
    tab.editorView.destroy();
    tab.editorView = null;
  }
  calls().renderTabContent(current, tab);
}

export function destroyCurrentTab(state: SessionState): void {
  const tab = state.currentTab;
  if (tab?.type !== 'diff' || !tab.editorView) return;
  tab.editorView.destroy();
  tab.editorView = null;
  // Clear stale search/goto-line bar references
  delete view.diffBody?._cmSearchBar;
  delete view.diffBody?._cmGotoLine;
}

export function openDiffTab(sessionId: string, diffId: string, data: McpDiffData): void {
  const state = getSessionState(sessionId);

  // A diff shown before goes; the files stay open behind this one.
  destroyCurrentTab(state);

  state.currentTab = {
    type: 'diff',
    label: data.tabName || basename(data.oldFilePath),
    filePath: data.oldFilePath,
    diffId,
    oldContent: data.oldContent,
    version: data.oldVersion,
    newContent: data.newContent,
    resolved: false,
    editorView: null,
  };

  state.panelVisible = true;

  if (currentPanel.sessionId === sessionId) {
    showPanel(state);
    calls().renderPanel(sessionId);
  }
}

/** A diff view made for the tab, in the mode chosen. */
function createDiffView(body: HTMLElement, tab: DiffCurrent): DiffView {
  const inline = diffMode() === 'inline';
  const { page } = calls();
  const made = inline ? page.createUnifiedMergeViewer(body, tab.oldContent, tab.newContent, tab.filePath) : page.createMergeViewer(body, tab.oldContent, tab.newContent, tab.filePath);
  tab._diffMode = inline ? 'inline' : 'side-by-side';
  made.dom.addEventListener('click', () => {
    made.dom.focus();
  });
  return made;
}

export function renderDiffContent(sessionId: string, tab: DiffCurrent): void {
  const body = present(view.diffBody, 'diff body');
  body.replaceChildren();

  // Update diff toolbar info
  view.shell.diff.title = tab.label;
  view.shell.diff.path = tab.filePath || '';

  if (!tab.editorView) tab.editorView = createDiffView(body, tab);
  else body.appendChild(tab.editorView.dom);

  // Accept/reject buttons
  if (!tab.resolved) {
    view.shell.diff.actionsDisplay = 'flex';
    view.shell.diff.answers = {
      accept: () => {
        void handleDiffAction(sessionId, tab, 'accept');
      },
      reject: () => {
        void handleDiffAction(sessionId, tab, 'reject');
      },
    };
  } else {
    view.shell.diff.actionsDisplay = 'none';
  }
  paintShell();
}

/** Sends the answer to the CLI, with the text as edited when an accepted one was changed. */
function answerDiff(sessionId: string, tab: DiffCurrent, action: 'accept' | 'reject'): Promise<boolean | undefined> {
  if (action === 'reject') return api().mcpDiffResponse(sessionId, tab.diffId, 'reject', null);
  const editedContent = editedDiffText(tab);
  if (editedContent && editedContent !== tab.newContent) {
    return api().mcpDiffResponse(sessionId, tab.diffId, 'accept-edited', editedContent, ...eolChosenArgs(tab.editorView));
  }
  return api().mcpDiffResponse(sessionId, tab.diffId, 'accept', null);
}

export async function handleDiffAction(sessionId: string, tab: DiffCurrent, action: 'accept' | 'reject'): Promise<void> {
  if (tab.resolved) return;
  tab.resolved = true;

  const answered = answerDiff(sessionId, tab, action);

  view.shell.diff.actionsDisplay = 'none';
  paintShell();
  // The first answer wins; a paired phone may have given it a moment earlier.
  if ((await answered) === false) {
    closeDiffByDiffId(sessionId, tab.diffId);
    alertOnTarget('This change was already answered on a paired phone, so your answer was not used.');
  }
}

/** The diff goes; the file shown before it, if any, is back. */
export function leaveDiffTab(sessionId: string, state: SessionState): void {
  destroyCurrentTab(state);
  const file = state.editors?.active || state.editors?.lastUsed();
  state.currentTab = file ? { type: 'file', filePath: file.path } : null;
  state.panelVisible = state.explorerVisible || !!state.currentTab;
  if (currentPanel.sessionId !== sessionId) return;
  if (state.panelVisible) calls().renderPanel(sessionId);
  else hidePanel();
}

export function closeAllDiffs(sessionId: string): void {
  const state = filePanelState.get(sessionId);
  if (state?.currentTab?.type === 'diff') leaveDiffTab(sessionId, state);
}

export function closeDiffByDiffId(sessionId: string, diffId: string): void {
  const state = filePanelState.get(sessionId);
  if (state?.currentTab?.type !== 'diff' || state.currentTab.diffId !== diffId) return;

  state.currentTab.resolved = true;
  leaveDiffTab(sessionId, state);
}
