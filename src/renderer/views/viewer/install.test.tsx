// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The viewers' installation (install.ts) and the hooks of the page (page-hooks.ts): what a page that installs the
// viewers gets: the flush hook, the Save key kept from the browser, the find keys of the panels.
import { describe, expect, test } from 'vitest';
import { keymapBindings } from '../../app/keymap/keymap';
import { installViewer } from './install';
import { clearViewerHooks } from './editor-tabs.scenarios';
import { setViewerPageHooks, viewerPageHooks } from './page-hooks';
import { flushViewerDrafts } from './viewer-panel';

const bound = (): string[] => keymapBindings().flatMap((group) => group.ids);

describe('setViewerPageHooks', () => {
  test('sets the hooks it is given and keeps the others', () => {
    const confirm = (): Promise<boolean> => Promise.resolve(true);
    const reveal = (): null => null;
    setViewerPageHooks({ gitChangesConfirm: confirm });
    setViewerPageHooks({ projectTreeReveal: reveal });
    expect(viewerPageHooks.gitChangesConfirm).toBe(confirm);
    expect(viewerPageHooks.projectTreeReveal).toBe(reveal);
    clearViewerHooks('gitChangesConfirm');
    expect(viewerPageHooks.gitChangesConfirm).toBeUndefined();
    expect(viewerPageHooks.projectTreeReveal).toBe(reveal);
  });
});

describe('installViewer', () => {
  test('gives the page the flush hook and binds the Save and find keys, the find keys once', () => {
    expect(viewerPageHooks.flushViewerDrafts).toBeUndefined();
    installViewer();
    expect(viewerPageHooks.flushViewerDrafts).toBe(flushViewerDrafts);
    expect(bound().filter((id) => id === 'save-page-off')).toHaveLength(1);
    expect(bound().filter((id) => id === 'viewer-find')).toHaveLength(1);
    installViewer();
    expect(bound().filter((id) => id === 'viewer-find')).toHaveLength(1);
    const save = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true });
    document.dispatchEvent(save);
    expect(save.defaultPrevented).toBe(true);
  });
});
