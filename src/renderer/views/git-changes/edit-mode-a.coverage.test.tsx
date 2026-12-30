// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Changes tab's edit mode (edit-mode.ts), first half: the session helpers, the draft kept for a file, the window's
// events and what Save shows.
// Run: npx vitest run src/renderer/views/git-changes/edit-mode-a.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { bindGitEditEvents, gitDropEditDraft, gitDropEditSession, gitEditDirty, gitEditFilePath, gitEditSessions, gitEditState, gitEditText, gitFollowDraft, gitKeepEdit, gitStopDraftTimer, gitWatchEdit } from './edit-mode';
import type { GitEditSession } from './edit-mode';
import { pageDeps } from './page-deps';
import { callsOf } from '../../../../testing/must';
import type { EditorView } from '@codemirror/view';
import type { EditorState, Text } from '@codemirror/state';
import { partly, unchecked } from '../../../../testing/stand-in';
import { wireGitChanges } from '../../app/wire/git-changes';

wireGitChanges();

type Api = Record<string, unknown>;
const shared = vi.fn();
const original = pageDeps.shareViewerDraft;

/** A session of a file in edit mode whose editor holds `text`. */
function session(text: string, saved = text, extra: Partial<GitEditSession> = {}): GitEditSession & { text: string; destroyed: boolean } {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const out: GitEditSession & { text: string; destroyed: boolean } = {
    text,
    destroyed: false,
    host,
    version: 1,
    saved,
    busy: false,
    filePath: '/r/f.ts',
    kept: null,
    draftTimer: null,
    view: partly<EditorView>({
      state: partly<EditorState>({ doc: partly<Text>({ toString: () => out.text }) }),
      destroy() {
        out.destroyed = true;
      },
      focus() {},
      requestMeasure() {},
    }),
    ...extra,
  };
  return out;
}

function useApi(api: Api): void {
  Object.assign(window, { api });
}

beforeEach(() => {
  shared.mockClear();
  pageDeps.shareViewerDraft = shared as typeof pageDeps.shareViewerDraft;
});
afterEach(() => {
  pageDeps.shareViewerDraft = original;
  gitEditSessions.clear();
  document.body.replaceChildren();
  delete unchecked<{ cmGetText?: unknown }>(window).cmGetText;
  delete unchecked<{ cmSetText?: unknown }>(window).cmSetText;
  vi.useRealTimers();
});

test('the path of a file on disk follows the platform and drops a trailing separator of the repository', () => {
  useApi({ platform: 'linux' });
  expect(gitEditFilePath({ path: '/work/shop/' }, 'src/a.ts')).toBe('/work/shop/src/a.ts');
  useApi({ platform: 'win32' });
  expect(gitEditFilePath({ path: 'C:\\work\\shop\\' }, 'src/a.ts')).toBe('C:\\work\\shop\\src\\a.ts');
  expect(gitEditFilePath({ path: 'C:\\work\\shop' }, 'a.ts')).toBe('C:\\work\\shop\\a.ts');
});

test('stopping the draft timer clears one that is running and leaves none', () => {
  vi.useFakeTimers();
  const timed = session('a');
  const fired = vi.fn();
  timed.draftTimer = unchecked<GitEditSession['draftTimer']>(setTimeout(fired, 100));
  gitStopDraftTimer(timed);
  vi.advanceTimersByTime(500);
  expect(fired).not.toHaveBeenCalled();
  expect(timed.draftTimer).toBeNull();
  gitStopDraftTimer(timed);
  expect(timed.draftTimer).toBeNull();
});

test("the text of an editor comes from the editor's own reader when the page has it, else from the document", () => {
  const one = session('doc text');
  expect(gitEditText(one.view)).toBe('doc text');
  Object.assign(window, { cmGetText: (view: { state: { doc: { toString(): string } } }) => `crlf:${view.state.doc.toString()}` });
  expect(gitEditText(one.view)).toBe('crlf:doc text');
});

test('a file is dirty when its editor holds text other than what was saved', () => {
  expect(gitEditDirty(session('a', 'a'))).toBe(false);
  expect(gitEditDirty(session('b', 'a'))).toBe(true);
});

test('dropping the draft of a file tells the viewers it is clean, once, and only when a draft was kept', () => {
  const removeDraft = vi.fn();
  useApi({ removeDraft });
  const none = session('a');
  gitDropEditDraft(none);
  const unset = session('a', 'a', { kept: unchecked<null>(undefined) });
  gitDropEditDraft(unset);
  expect(removeDraft).not.toHaveBeenCalled();
  const kept = session('typed', 'saved', { kept: 'typed' });
  gitDropEditDraft(kept);
  expect(kept.kept).toBeNull();
  const clean = { filePath: '/r/f.ts', state: 'clean', content: 'saved' };
  expect(removeDraft).toHaveBeenCalledWith('/r/f.ts', clean);
  expect(shared).toHaveBeenCalledWith(clean);
  gitDropEditDraft(kept);
  expect(removeDraft).toHaveBeenCalledTimes(1);
  // Without the API's remove, the viewers are still told.
  useApi({});
  gitDropEditDraft(session('x', 'x', { kept: 'x' }));
  expect(shared).toHaveBeenCalledTimes(2);
});

test('keeping an edit: nothing to do without the API or a session that is not in edit mode', () => {
  const free = session('typed', 'saved');
  useApi({});
  gitEditSessions.add(free);
  expect(gitKeepEdit(free)).toBe(true);
  const setDraft = vi.fn(() => ({ ok: true }));
  useApi({ setDraft });
  gitEditSessions.delete(free);
  expect(gitKeepEdit(free)).toBe(true);
  expect(setDraft).not.toHaveBeenCalled();
});

test('keeping an edit that was undone drops the draft', () => {
  const removeDraft = vi.fn();
  useApi({ setDraft: vi.fn(), removeDraft });
  const undone = session('saved', 'saved', { kept: 'typed' });
  gitEditSessions.add(undone);
  expect(gitKeepEdit(undone)).toBe(true);
  expect(removeDraft).toHaveBeenCalledTimes(1);
  expect(undone.kept).toBeNull();
});

test('keeping unsaved text writes the draft once, tells the viewers, and says false when it could not be written', () => {
  const setDraft = vi.fn(() => ({ ok: true }));
  useApi({ setDraft });
  const dirty = session('typed', 'saved');
  gitEditSessions.add(dirty);
  expect(gitKeepEdit(dirty)).toBe(true);
  expect(setDraft).toHaveBeenCalledWith('/r/f.ts', { content: 'typed', base: 'saved' });
  expect(dirty.kept).toBe('typed');
  expect(shared).toHaveBeenCalledWith({ filePath: '/r/f.ts', state: 'dirty', content: 'typed', base: 'saved' });
  expect(gitKeepEdit(dirty)).toBe(true);
  expect(setDraft).toHaveBeenCalledTimes(1);
  const failing = session('typed', 'saved');
  gitEditSessions.add(failing);
  useApi({ setDraft: () => undefined });
  expect(gitKeepEdit(failing)).toBe(false);
  expect(failing.kept).toBeNull();
});

test('text kept in another editor of the same file is followed: dirty text is kept, clean text becomes what was saved', () => {
  const set = vi.fn();
  Object.assign(window, { cmSetText: set });
  const one = session('mine', 'base', { kept: null });
  const heard = vi.fn();
  gitWatchEdit(one, heard);
  gitFollowDraft(one, { state: 'dirty' });
  gitFollowDraft(one, { state: 'dirty', content: 42 });
  expect(heard).not.toHaveBeenCalled();
  gitFollowDraft(one, { state: 'dirty', content: 'theirs' });
  expect(one.kept).toBe('theirs');
  expect(one.saved).toBe('base');
  expect(set).toHaveBeenLastCalledWith(one.view, 'theirs');
  expect(heard).toHaveBeenCalledTimes(1);
  one.text = 'clean text';
  set.mockClear();
  gitFollowDraft(one, { state: 'clean', content: 'clean text' });
  expect(one.kept).toBeNull();
  expect(one.saved).toBe('clean text');
  expect(set).not.toHaveBeenCalled();
  expect(heard).toHaveBeenCalledTimes(2);
});

test("the window's events are bound once, and follow the drafts of the file or keep what was typed before the window goes", () => {
  const add = window.addEventListener;
  Object.assign(window, { addEventListener: undefined });
  bindGitEditEvents();
  Object.assign(window, { addEventListener: add });
  const spy = vi.spyOn(window, 'addEventListener');
  bindGitEditEvents();
  bindGitEditEvents();
  expect(spy.mock.calls.map((call) => call[0])).toEqual(['viewer-drafts-changed', 'beforeunload']);

  const mine = session('mine', 'mine');
  const other = session('other', 'other', { filePath: '/r/other.ts' });
  gitEditSessions.add(mine);
  gitEditSessions.add(other);
  window.dispatchEvent(new CustomEvent('viewer-drafts-changed', { detail: { filePath: '/r/f.ts', state: 'clean', content: 'new' } }));
  expect(mine.saved).toBe('new');
  expect(other.saved).toBe('other');
  window.dispatchEvent(new CustomEvent('viewer-drafts-changed'));
  expect(mine.saved).toBe('new');

  useApi({ setDraft: () => ({ ok: true }) });
  const calm = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(calm);
  expect(calm.defaultPrevented).toBe(false);
  mine.text = 'typed';
  useApi({ setDraft: () => ({ ok: false }) });
  const stopped = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(stopped);
  expect(stopped.defaultPrevented).toBe(true);
  expect(unchecked<{ returnValue: unknown }>(stopped).returnValue).toBe(false);
  spy.mockRestore();
});

test('a file that leaves edit mode takes its editor and its place away', () => {
  vi.useFakeTimers();
  const fired = vi.fn();
  const one = session('a');
  one.draftTimer = unchecked<GitEditSession['draftTimer']>(setTimeout(fired, 50));
  gitEditSessions.add(one);
  const parent = document.createElement('div');
  parent.appendChild(one.host);
  gitDropEditSession(one);
  vi.advanceTimersByTime(100);
  expect(fired).not.toHaveBeenCalled();
  expect(gitEditSessions.has(one)).toBe(false);
  expect(one.destroyed).toBe(true);
  expect(parent.children).toHaveLength(0);
});

test('Save shows saving while a save runs, unsaved text, or nothing to save, and watchers hear it until they leave', () => {
  const one = session('a', 'a');
  expect(gitEditState(one)).toBe('clean');
  one.text = 'b';
  expect(gitEditState(one)).toBe('dirty');
  one.busy = true;
  expect(gitEditState(one)).toBe('saving');
  const first = vi.fn();
  const second = vi.fn();
  const stopFirst = gitWatchEdit(one, first);
  gitWatchEdit(one, second);
  gitFollowDraft(one, { state: 'dirty', content: 'b' });
  stopFirst();
  gitFollowDraft(one, { state: 'dirty', content: 'b' });
  expect([callsOf(first).length, callsOf(second).length]).toEqual([1, 2]);
});
