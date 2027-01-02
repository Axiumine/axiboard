// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions list keeps beside its model: the collapsed headers, the open "older" lists, a rename in progress.
import { describe, expect, test, vi } from 'vitest';
import type { ItemData, SessionRowData, SessionsListData, SessionsModel } from './model';
import type { SidebarSession } from '../types';
import { initialsOf, SidebarUi } from './ui-state';
import type { RenameEntry } from './ui-state';
import { unchecked } from '../../../../../testing/stand-in';

/** The rename open on a row. */
function renamingOf(ui: SidebarUi, sessionId: string): RenameEntry {
  const entry = ui.renaming.get(sessionId);
  if (!entry) throw new Error('no rename open on ' + sessionId);
  return entry;
}

const row = (sessionId: string): SessionRowData => unchecked<SessionRowData>({ kind: 'session', id: 'si-' + sessionId, sessionId });
const slug = (id: string, expanded: boolean): ItemData => unchecked<ItemData>({ kind: 'slug', id, expanded });
const list = (key: string, visible: ItemData[] = [], older: ItemData[] = []): SessionsListData => unchecked<SessionsListData>({ folderKey: key, visible, older });

function model(parts: Partial<SessionsModel> = {}): SessionsModel {
  return { folders: null, flat: null, sortedOrder: [], shown: [], ids: new Set(), keys: new Set(), ...parts };
}

const folder = (id: string, collapsed: boolean, items: ItemData[], worktrees: { id: string; collapsed: boolean; list: SessionsListData }[] = []) => unchecked<NonNullable<SessionsModel['folders']>[number]>({ id, collapsed, list: list(id, items), worktrees });

describe('initialsOf', () => {
  test('headers, worktrees and slug groups start as the model says', () => {
    const folders = [folder('project-a', true, [slug('slug-one', true), row('s1')], [{ id: 'project-w', collapsed: false, list: list('project-w', [slug('slug-two', false)]) }])];
    const flat = list('flat', [slug('slug-flat', false)], [slug('slug-old', true)]);
    const initials = initialsOf(model({ folders, flat }));
    expect([...initials.collapsed]).toEqual([
      ['ph-project-a', true],
      ['ph-project-w', false],
      ['slug-flat', true],
      ['slug-old', false],
      ['slug-one', false],
      ['slug-two', true],
    ]);
  });

  test('by agent, each agent and the slug groups of its list start as the model says', () => {
    const agents = unchecked<NonNullable<SessionsModel['agents']>>([{ id: 'agent-a', collapsed: true, list: list('agent-a', [slug('slug-one', true)]) }]);
    expect([...initialsOf(model({ agents })).collapsed]).toEqual([
      ['ph-agent-a', true],
      ['slug-one', false],
    ]);
  });

  test('a model with no folders and no flat list has nothing to start', () => {
    expect(initialsOf(model()).collapsed.size).toBe(0);
    expect(initialsOf(model({ folders: null, flat: null })).collapsed.size).toBe(0);
  });
});

describe('SidebarUi', () => {
  test('subscribe hears every bump until the unsubscribe, and the version counts them', () => {
    const ui = new SidebarUi();
    const heard = vi.fn();
    const off = ui.subscribe(heard);
    expect(ui.getVersion()).toBe(0);
    ui.bump();
    ui.bump(true);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(ui.getVersion()).toBe(2);
    off();
    ui.bump();
    expect(heard).toHaveBeenCalledTimes(2);
    expect(ui.getVersion()).toBe(3);
  });

  test('sync keeps what is on screen, starts what is new and forgets what left', () => {
    const ui = new SidebarUi();
    ui.setCollapsed('ph-a', false);
    ui.setCollapsed('ph-gone', true);
    ui.setOlderOpen('older-a', true);
    ui.setOlderOpen('older-gone', true);
    const kept = row('kept');
    const gone = row('gone');
    const session = { sessionId: 'kept', name: 'Kept' } as SidebarSession;
    ui.beginRename(kept, session);
    ui.beginRename(gone, { sessionId: 'gone' });
    ui.frozen.set('stale', row('stale'));
    ui.overrides.set('kept', 'typed');
    const next = model({
      folders: [folder('a', true, [])],
      keys: new Set(['ph-a', 'older-a', 'older-fresh', 'slug-x']),
      ids: new Set(['si-kept']),
    });
    ui.sync(next);
    expect(ui.isCollapsed('ph-a')).toBe(false);
    expect(ui.isCollapsed('ph-gone')).toBe(false);
    expect(ui.isOlderOpen('older-a')).toBe(true);
    expect(ui.isOlderOpen('older-gone')).toBe(false);
    expect(ui.isOlderOpen('older-fresh')).toBe(false);
    expect([...ui.renaming.keys()]).toEqual(['kept']);
    expect([...ui.frozen.keys()]).toEqual(['kept']);
    expect(ui.overrides.size).toBe(0);
  });

  test('sync gives a new header the collapsed state of the model', () => {
    const ui = new SidebarUi();
    ui.sync(model({ folders: [folder('b', true, [])], keys: new Set(['ph-b']) }));
    expect(ui.isCollapsed('ph-b')).toBe(true);
  });

  test('setCollapsed and setOlderOpen store the value and draw again (synchronously on request)', () => {
    const ui = new SidebarUi();
    const heard = vi.fn();
    ui.subscribe(heard);
    ui.setCollapsed('ph-a', true, true);
    ui.setOlderOpen('older-a', true);
    expect(ui.isCollapsed('ph-a')).toBe(true);
    expect(ui.isOlderOpen('older-a')).toBe(true);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  test('a rename starts from the name, the title or the summary, as typed', () => {
    const cases: [Partial<SidebarSession>, string][] = [
      [{ name: 'Mine', aiTitle: 'T', summary: 'S' }, 'Mine'],
      [{ name: '', aiTitle: 'Title', summary: 'S' }, 'Title'],
      [{ summary: 'Sum' }, 'Sum'],
      [{ summary: null }, ''],
      [{}, 'undefined'],
    ];
    for (const [fields, expected] of cases) {
      const ui = new SidebarUi();
      const session = { sessionId: 's1', ...fields } as SidebarSession;
      const data = row('s1');
      ui.beginRename(data, session);
      expect(ui.renaming.get('s1')).toEqual({ session, initial: expected, cancelled: false });
      expect(ui.frozen.get('s1')).toBe(data);
    }
  });

  test('a second rename on the same row changes nothing', () => {
    const ui = new SidebarUi();
    const heard = vi.fn();
    ui.subscribe(heard);
    const session = { sessionId: 's1', name: 'A' } as SidebarSession;
    ui.beginRename(row('s1'), session);
    const entry = ui.renaming.get('s1');
    ui.beginRename(row('s1'), { sessionId: 's1', name: 'B' });
    expect(ui.renaming.get('s1')).toBe(entry);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  test('endRename leaves the typed text in the summary, once, for the entry that is open', () => {
    const ui = new SidebarUi();
    ui.beginRename(row('s1'), { sessionId: 's1', name: 'A' });
    const entry = renamingOf(ui, 's1');
    const heard = vi.fn();
    ui.subscribe(heard);
    ui.endRename('s1', { ...entry }, 'other entry');
    expect(ui.renaming.has('s1')).toBe(true);
    expect(heard).not.toHaveBeenCalled();
    ui.endRename('s1', entry, null);
    expect(ui.renaming.has('s1')).toBe(false);
    expect(ui.overrides.get('s1')).toBe('');
    ui.beginRename(row('s2'), { sessionId: 's2' });
    ui.endRename('s2', renamingOf(ui, 's2'), 'Typed');
    expect(ui.overrides.get('s2')).toBe('Typed');
    expect(heard).toHaveBeenCalledTimes(3);
  });
});
