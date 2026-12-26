// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The *Html builders the legacy Pull Requests detail view wrote as strings
// (prdMessageHtml, prdChecksHtml, prFilesHtml, prEditorHtml...): the production
// components drawn as static markup, for the node tests that call them by name
// (testing/pull-requests-vm.js assigns them onto the context, test/
// pull-request-detail-view.test.js loads them with the modules). Boolean
// attributes and void elements come out as the legacy markup had them
// (`hidden`, `checked`, not `hidden=""`; `<input ...>`, not `<input .../>`).
/// <reference path="./jsdom-shim.d.ts" />
import { createElement } from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { Checks, Commits, CheckDot, CheckIcon, LogText, When } from '../src/renderer/views/pull-requests/commits-checks';
import type { Icons } from '../src/renderer/views/pull-requests/commits-checks-helpers';
import {
  PrDepsProvider, PrdCommitsGroup, PrdComposer, PrdConversation, PrdEvent, PrdEventText, PrdHunk, PrdLabel, PrdMessage,
  PrdReviewerState, PrdSidebar, PrdStatusBox, PrdTabs, PrdThread, PrdTimeline,
} from '../src/renderer/views/pull-requests/conversation';
import type {
  PrCommit, PrConversation, PrDrafts, PrEvent, PrHead, PrLabel, PrListItem, PrMessage, PrThread, PrdMessageProps,
} from '../src/renderer/views/pull-requests/conversation';
import { PrReviewBody } from '../src/renderer/views/pull-requests/detail-dialogs';
import type { CommitsEntryD, ChecksEntryD, DetailState } from '../src/renderer/views/pull-requests/detail';
import { prdDeps } from '../src/renderer/views/pull-requests/detail';
import { FilesTools, PrFiles, PrPatch } from '../src/renderer/views/pull-requests/files';
import type { FilesProps } from '../src/renderer/views/pull-requests/files';
import { PrEditorMarkup } from '../src/renderer/views/pull-requests/conversation';
import type { EditorButton } from '../src/renderer/views/pull-requests/pr-editor';
import type { Search } from '../src/renderer/views/pull-requests/search';
import type { FilesEntry, PrFile } from '../src/renderer/views/pull-requests/tab';
import { partly, unchecked } from './stand-in';

const legacyBooleans = (html: string): string => html.replace(/ (checked|hidden|disabled|selected|readonly)=""/g, ' $1').replace(/\/>/g, '>');

/**
 * The modules' icons are SVG strings read into elements with a <template>:
 * a document is needed, and the context a vm test gives has none that can.
 */
function withDocument<T>(fn: () => T): T {
  const own = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const real = unchecked<Document | undefined>(own && Reflect.get(own, 'value'));
  if (real && typeof real.createElement === 'function' && typeof unchecked<HTMLTemplateElement>(real.createElement('template')).content === 'object') return fn();
  Object.defineProperty(globalThis, 'document', { value: new JSDOM('<!doctype html><body></body>').window.document, configurable: true, writable: true, enumerable: true });
  try {
    return fn();
  } finally {
    if (own) Object.defineProperty(globalThis, 'document', own); else Reflect.deleteProperty(globalThis, 'document');
  }
}

/** A component's markup, with the page's deps. */
const markup = (element: ReactElement): string => withDocument(() => legacyBooleans(
  renderToStaticMarkup(createElement(PrDepsProvider, { deps: prdDeps(), children: element })),
));

const icons = (): Icons => unchecked<Icons>(prdDeps().icons);

// --- Conversation ---

export const prdLabelHtml = (label: PrLabel): string => markup(createElement(PrdLabel, { label }));

export const prdCheckDot = (state: string | null | undefined): string => markup(createElement(CheckDot, { state }));

export const prdCheckIcon = (bucket: string): string => markup(createElement(CheckIcon, { bucket, icons: icons() }));

export const prdWhen = (iso: string | null | undefined, now?: Date): string => markup(createElement(When, { iso, now }));

export const prdTabsHtml = (pr: PrListItem, d: DetailState): string => markup(createElement(PrdTabs, { pr, d }));

export const prdMessageHtml = (message: PrMessage, opts: Omit<PrdMessageProps, 'message'> = {}): string => markup(createElement(PrdMessage, { message, ...opts, draft: opts.draft ?? null }));

export const prdHunkHtml = (hunk: string | null | undefined, lines = 5, path = ''): string => markup(createElement(PrdHunk, { hunk, lines, path }));

type BuildOpts = { prAuthor?: string; now?: Date; d: DetailState; drafts: PrDrafts };

export const prdThreadHtml = (thread: PrThread, { prAuthor = '', now = new Date(), d, drafts }: BuildOpts): string => markup(createElement(PrdThread, { thread, prAuthor, now, d, drafts }));

export const prdEventText = (event: PrEvent): string => markup(createElement(PrdEventText, { event }));

export const prdEventHtml = (event: PrEvent, now?: Date): string => markup(createElement(PrdEvent, { event, now }));

export const prdCommitsGroupHtml = (commits: PrCommit[], now?: Date): string => markup(createElement(PrdCommitsGroup, { commits, now }));

export const prdStatusBoxHtml = (pr: PrListItem, conv?: PrConversation | null): string => markup(createElement(PrdStatusBox, { pr, conv }));

export const prdComposerHtml = (pr: PrListItem, conv: PrConversation | null | undefined, drafts: PrDrafts): string => markup(createElement(PrdComposer, { pr, conv, drafts }));

export const prdReviewerStateHtml = (state?: string): string => markup(createElement(PrdReviewerState, { state }));

export const prdSidebarHtml = (head: PrHead): string => markup(createElement(PrdSidebar, { head }));

export const prdTimelineHtml = (conv: PrConversation, { pr, now = new Date(), d, drafts }: { pr: { author?: string }; now?: Date; d: DetailState; drafts: PrDrafts }): string =>
  markup(createElement(PrdTimeline, { conv, pr: partly<PrListItem>(pr), now, d, drafts }));

export const prdConversationHtml = (conv: PrConversation | null | undefined, { pr, now = new Date(), d, drafts }: { pr: PrListItem; now?: Date; d: DetailState; drafts: PrDrafts }): string =>
  markup(createElement(PrdConversation, { conv, pr, now, d, drafts }));

// --- Commits and Checks ---

export const prdCommitsHtml = (entry: CommitsEntryD | null | undefined, { d, now = new Date() }: { d: Pick<DetailState, 'openCommits'>; now?: Date }): string =>
  markup(createElement(Commits, { entry, openCommits: d.openCommits, now, icons: icons() }));

export const prdChecksHtml = (entry: ChecksEntryD | null | undefined, { d }: { d: Pick<DetailState, 'openLogs' | 'logs'> }): string =>
  markup(createElement(Checks, { entry, openLogs: d.openLogs, logs: d.logs, canOpenActions: typeof unchecked<{ window?: { openActionsRun?: unknown } }>(globalThis).window?.openActionsRun === 'function', icons: icons() }));

export const prdLogHtml = (text: string | null | undefined): string => markup(createElement(LogText, { text }));

// --- Dialogs and editors ---

export const prdReviewDialogHtml = (_pr: unknown, { mine = false }: { mine?: boolean } = {}): string => markup(createElement(PrReviewBody, { mine }));

export type PrEditorOptions = { key: string; text?: string; placeholder?: string; buttons?: EditorButton[]; cancel?: boolean; hint?: string };

/** One editor's markup: `key` names it, `buttons` are its actions, `cancel` adds Cancel. */
export const prEditorHtml = ({ key, text = '', placeholder = 'Leave a comment', buttons = [], cancel = false, hint = '' }: PrEditorOptions): string =>
  markup(createElement(PrEditorMarkup, { editorKey: key, text, placeholder, buttons, cancel, hint }));

// --- Files ---

/** An open pull request's changed files, as a tree or a list. */
export const prFilesHtml = (entry: FilesEntry | null | undefined, { open, view = 'tree', closedFolders, viewed = null, search = null }: Pick<FilesProps, 'open' | 'view' | 'closedFolders' | 'viewed'> & { search?: Search | null } = {}): string =>
  markup(createElement(PrFiles, { entry, open, view, closedFolders, viewed, search }));

/** A file's diff: GitHub's patch, or the one read for it, or why there is none. */
export const prPatchHtml = (file: PrFile): string => markup(createElement(PrPatch, { file }));

/** The tools over the files: Expand all and Collapse all, then Tree and List. */
export const prFilesToolsHtml = (view: string): string => markup(createElement(FilesTools, { view }));
