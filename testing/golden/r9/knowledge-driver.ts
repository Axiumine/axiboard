// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a scenario of the Node Knowledge golden (knowledge.fixtures.ts) drives its page with.

export interface Rect { left: number; top: number; width: number; height: number }

/** What the driver lets a scenario do; each side implements it on its page. */
export interface Driver {
  /** The answer of getKnowledgeStatus from now on (it is copied at each call). */
  status(status: unknown): void;
  /** The answer of an IPC method (a value, or a function of its arguments), from now on. */
  answer(method: string, value: unknown): void;
  /** The answer of knowledgeQuery for a CBM tool (a value, or a function of (args, folder)). */
  tool(name: string, value: unknown): void;
  /** The next call of the method stays pending until release(). */
  hold(method: string): void;
  release(method: string, value?: unknown): void;
  /** Whether window.createEditableViewer and window.createCodeEditor exist (fake editors). */
  editors(on: boolean): void;
  /** When the Files tab's editor shows the file selected for it: with the tab, only after openFileInProjectEditor, or never. */
  editorAppears(mode: 'now' | 'late' | 'never'): void;
  /** Where the Lens slot sits on the page (null: no size, as when hidden). */
  slot(rect: Rect | null): void;
  /** The app's accent colour and theme; fires the events the page fires. */
  theme(change: { accent?: string; name?: string | null }): Promise<void>;
  /** The project page on the Node Knowledge tab: renderKnowledgeTab(project, #ws-body), then the view if given. */
  open(view?: string): Promise<void>;
  /** The page drawn again (a projects-changed): a new #ws-body, renderKnowledgeTab on it. */
  redraw(): Promise<void>;
  /** Another tab of the project page is on screen: its body is not the tab's. */
  showTab(tab: string): Promise<void>;
  /** knRenderSideCard(project, #ws-kn-card) of the project's Overview. */
  sideCard(): Promise<void>;
  click(selector: string): Promise<void>;
  input(selector: string, value: string): Promise<void>;
  change(selector: string, value: string): Promise<void>;
  /** A click on a checkbox: it flips and fires input and change. */
  toggle(selector: string): Promise<void>;
  submit(selector: string): Promise<void>;
  keydown(selector: string, key: string, init?: object): Promise<void>;
  /**
   * Before a click whose legacy handler fails after its first await (it reads event.currentTarget, which is null
   * by then, to enable its button again): the failure of the handler is swallowed instead of ending the run.
   * Does nothing for a handler React attaches.
   */
  tolerate(selector: string): Promise<void>;
  /** Any event of that type on the element (the editor host's 'cm-save'). */
  event(selector: string, type: string): Promise<void>;
  /** Types into a fake editor (its host selector). */
  editorType(host: string, text: string): Promise<void>;
  tick(ms: number): Promise<void>;
  emit(method: string, ...args: unknown[]): Promise<void>;
  resize(): Promise<void>;
  /** An event of the Lens webview ('dom-ready'). */
  webviewEvent(name: string): Promise<void>;
  dialogSubmit(): Promise<void>;
  dialogCancel(): Promise<void>;
  // The globals the rest of the page calls
  knOpenImpact(folder: string, against?: string, ref?: string): Promise<void>;
  knOpenFileSymbols(folder: string, rel: string): Promise<void>;
  knOpenSearch(folder: string, query: string): Promise<void>;
  knIsAttached(folder: string): Promise<void>;
  knImpactButtonHtml(): Promise<void>;
  knGitMenuItems(kind: 'uncommitted' | 'commit' | 'other', commitHash?: string, folder?: string): Promise<void>;
  menuClick(label: string): Promise<void>;
  knInstallAgents(): Promise<void>;
  settle(): Promise<void>;
  snap(label: string): void;
}
