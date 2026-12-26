// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/// <reference lib="dom" />
// Types of the keyboard golden (R22b): what keyboard-scenarios.js uses of the app page
// (testing/golden/r22a/app-page.js). Declarations only.
import type { PageDocument, PageElement, PageList, PageSession } from '../r18a/types';

export type Where = 'main' | 'child';

/** A KeyboardEvent's fields; `_handled` marks a key a terminal already handled. */
export type KeyInit = KeyboardEventInit & { _handled?: boolean };

/** A key to press. */
export interface Press extends Partial<{ target: string | undefined }> {
  in?: Where;
  key: string;
  init?: KeyInit;
}

/** A window of the app page: the main one, or the detached sidebar's. */
export interface KeyboardWindow {
  document: PageDocument;
  Document: { prototype: { querySelectorAll(selector: string): PageList } };
  CSS: { highlights?: unknown };
  openSession(session: PageSession): unknown;
  jsonlSearch: { close(restore: boolean): unknown };
  showPromptDialog(options: { title: string }): Promise<unknown>;
  showNewSessionDialog(options: { projectPath: string }): unknown;
  showContextMenu(items: { label: string; onClick(): void }[], at: { x: number; y: number }): unknown;
  toggleOverviewMaximize(id: string): unknown;
  __kbResult: { value: unknown } | null;
}

/** The app page and its drivers, as far as the scenarios use it. */
export interface AppPage {
  env: { eval(code: string): unknown; fake: { take(): unknown[] } };
  w: KeyboardWindow;
  doc: PageDocument;
  snap(regions: string[], options: { storage: boolean }): Record<string, unknown>;
  close(): void;
  call<R>(fn: (w: KeyboardWindow) => R): Promise<Awaited<R>>;
  sessionOf(id: string): PageSession;
  /** The sidebar's window; none before the detach. */
  child(): KeyboardWindow;
  activeElementInPage(): Element | null;
  /** The element of a selector in the page; one that is missing throws where it is used. */
  findInPage(selector: string): PageElement;
  detach(): Promise<void>;
  tick(ms: number): Promise<void>;
  press(where: Where, key: string, init?: KeyInit, target?: string | null): Promise<boolean>;
}

/** Takes a step of a keyboard scenario. */
export type AddStep = (name: string, regions?: string[], extra?: Record<string, unknown>) => void;
