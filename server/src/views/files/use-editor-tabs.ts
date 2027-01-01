// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tabs of one place's editor: which is shown, which have unsaved text, what closes, and where Go Back leads.
import { rememberPlace } from '@axiboard/shared/editor-tabs-model';
import { isList } from '@axiboard/shared/is-record';
import { useContext, useEffect, useRef, useState } from 'react';
import type { ViewTarget } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { PreferencesContext, usePreference } from '../../ui/preferences';
import type { EditorHandle } from './editor';
import type { Closing } from './editor-close';
import { listDrafts } from './editor-drafts';
import { changeTabs, EDITOR_TABS, lastUsed, placedTab, refOf, scopeOfTarget, showTab, tabOf, withoutTabs, type Tab } from './editor-tabs';
import { fileOf } from './editor-view';
import { createKept } from './kept';

/** What the view was asked to show: a file, and a place in it. */
export interface Asked {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly create: boolean;
}

/** A place to come back to. */
interface Spot {
  readonly filePath: string;
  readonly line: number;
  readonly column: number;
  readonly tab: Tab;
}

interface Trail {
  readonly back: Spot[];
  readonly forward: Spot[];
}

const useKeptTrail = createKept<Trail>();

/** What a target says of a tab, so that coming back here opens it again. */
function focusedOn(target: ViewTarget, tab: Tab): ViewTarget {
  const ref = refOf(tab);
  if (!('filePath' in ref)) return { ...target, folder: ref.root, focusOn: { path: ref.path } };
  return { ...target, focusOn: { filePath: ref.filePath, ...(ref.anyPath ? { panel: '1' } : {}), ...(tab.untitled ? { untitled: '1' } : {}) } };
}

/** The tabs of the target's place, and how they change. */
function useStored(target: ViewTarget) {
  const preferences = useContext(PreferencesContext);
  const [all] = usePreference(EDITOR_TABS);
  const scope = scopeOfTarget(target);
  const tabs = all[scope] ?? [];
  const now = (): readonly Tab[] => preferences.get(EDITOR_TABS)[scope] ?? [];
  const change = (next: (tabs: readonly Tab[]) => readonly Tab[]): readonly Tab[] => changeTabs(preferences, scope, next);
  return { scope, tabs, active: lastUsed(tabs), now, change };
}

/** The other files a target asks to open behind the one it names: `also`, a JSON list of paths. */
function otherTabs(also: string | undefined, anyPath: boolean): Tab[] {
  const list: unknown = also ? JSON.parse(also) : [];
  return isList(list) ? list.flatMap((filePath) => (typeof filePath === 'string' ? [tabOf({ filePath, anyPath })] : [])) : [];
}

/** Opens what the target names, once for each target. */
function useAsked(target: ViewTarget, change: (next: (tabs: readonly Tab[]) => readonly Tab[]) => void) {
  const [ready, setReady] = useState(false);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [named] = useState(() => new Set<string>());
  const latest = useRef(change);
  latest.current = change;
  useEffect(() => {
    const ref = fileOf(target);
    setReady(true);
    if (!ref) return;
    const { line, column, create, untitled, also, panel } = { ...target.focusOn };
    const tab = tabOf(ref, { untitled: untitled === '1' });
    named.add(tab.path);
    // The one named ends in front.
    latest.current((tabs) => showTab(otherTabs(also, panel === '1').reduce(showTab, tabs), tab));
    const place = { path: tab.path, line: Number(line) || 0, column: Number(column) || 0, create: create === '1' };
    if (place.line || place.create) setAsked(place);
  }, [target, named]);
  return { ready, asked, named };
}

/** Which tabs have unsaved text: an editor on screen says it, and the drafts say it of the others. */
function useDirty() {
  const drafts = useLoaded('editorDrafts', listDrafts, ['draft-changed']);
  const [said] = useState(() => new Map<string, { dirty: boolean; unkept: boolean }>());
  const [, draw] = useState(0);
  const kept = new Set(drafts.data?.map((draft) => draft.filePath));
  const say = (path: string, dirty: boolean, unkept: boolean): void => {
    const was = said.get(path);
    if (was?.dirty === dirty && was.unkept === unkept) return;
    said.set(path, { dirty, unkept });
    draw((count) => count + 1);
  };
  const isDirty = (tab: Tab): boolean => said.get(tab.path)?.dirty ?? kept.has(tab.path);
  const isUnkept = ({ path }: Tab): boolean => said.get(path)?.dirty === true && said.get(path)?.unkept === true;
  return { isDirty, isUnkept, say, forget: (path: string) => said.delete(path) };
}

type Stored = ReturnType<typeof useStored>;
type Handles = Map<string, EditorHandle>;

/** Where Go Back and Go Forward lead, kept while the program runs. */
function useHistory(stored: Stored, handles: Handles, front: (tab: Tab) => void): { jumping: () => void; step: (direction: 1 | -1) => void } {
  const { dialogs } = useShell();
  const [trail] = useKeptTrail(stored.scope, () => ({ back: [], forward: [] }));
  /** The place on screen, while its editor is there. The tabs are new objects at each read: read them once. */
  const here = (): Spot | null =>
    stored
      .now()
      .toSorted((a, b) => b.used - a.used)
      .slice(0, 1)
      .flatMap((tab) => [handles.get(tab.path)].filter((handle) => handle !== undefined).map((handle) => ({ filePath: tab.path, ...handle.place(), tab })))[0] ?? null;
  /** Back or forward: the place left goes on the other list. */
  const step = (direction: 1 | -1): void => {
    const [from, to] = direction < 0 ? [trail.back, trail.forward] : [trail.forward, trail.back];
    const spot = from.pop();
    if (!spot) {
      dialogs.notice(direction < 0 ? 'Nothing to go back to' : 'Nothing to go forward to');
      return;
    }
    const left = here();
    if (left) to.push(left);
    stored.change((tabs) => placedTab(showTab(tabs, spot.tab), spot.filePath, spot));
    [handles.get(spot.filePath)].filter((handle) => handle !== undefined).forEach((handle) => handle.goTo(spot.line, spot.column));
    front(spot.tab);
  };
  return { jumping: () => rememberPlace(trail, here()), step };
}

/** Takes tabs away; the one now in the place of the shown one is shown, and with none left the view goes. */
function removing(stored: Stored, forget: (path: string) => void, { front, close }: { front: (tab: Tab) => void; close: () => void }) {
  return (paths: ReadonlySet<string>): void => {
    const before = stored.now();
    const at = before.findIndex((tab) => tab === lastUsed(before));
    const stays = before.filter((tab) => paths.has(tab.path)).every((tab) => tab !== lastUsed(before));
    const left = stored.change((tabs) => withoutTabs(tabs, paths));
    for (const path of paths) forget(path);
    if (stays) return;
    const next = left[Math.min(at, left.length - 1)];
    if (!next) {
      close();
      return;
    }
    stored.change((tabs) => showTab(tabs, next));
    front(next);
  };
}

export function useEditorTabs(target: ViewTarget) {
  const { link, dialogs, navigation } = useShell();
  const stored = useStored(target);
  const asked = useAsked(target, stored.change);
  const dirty = useDirty();
  const [handles] = useState<Handles>(() => new Map());
  // A place asked of a file that is open already: its editor goes there, also when the same one was asked before.
  const wanted = asked.asked;
  useEffect(() => {
    if (wanted?.line) handles.get(wanted.path)?.goTo(wanted.line, Math.max(1, wanted.column));
  }, [wanted, handles]);
  // The place says the file on screen, so that coming back opens it.
  const front = (tab: Tab): void => navigation.follow(focusedOn(target, tab));
  const history = useHistory(stored, handles, front);
  const show = (tab: Tab): void => {
    history.jumping();
    stored.change((tabs) => showTab(tabs, tab));
    front(tab);
  };
  const remove = removing(stored, dirty.forget, { front, close: () => navigation.close() });
  const closing: Closing = { link, dialogs, handle: (path) => handles.get(path), isDirty: dirty.isDirty, remove };
  const register = (path: string, handle: EditorHandle): (() => void) => {
    handles.set(path, handle);
    return () => {
      const at = handle.place();
      stored.change((tabs) => placedTab(tabs, path, at));
      handles.delete(path);
    };
  };
  return { ...stored, ...asked, ...history, dirty, handles, closing, show, remove, front, register };
}

export type EditorTabs = ReturnType<typeof useEditorTabs>;
