// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The viewer panel (viewer-panel.ts) over a toolbar that lacks buttons: the panel wires and sets only the buttons its
// toolbar has, so a toolbar without them (a host's own) works the same.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const hosts = vi.hoisted(() => ({ withoutDirtyDot: false }));

vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: () => {} }));
vi.mock('./viewer-toolbar', async (importOriginal) => {
  const real = await importOriginal<typeof import('./viewer-toolbar')>();
  return {
    ...real,
    // The real toolbar with its optional buttons taken off, as a host's toolbar may be.
    createViewerToolbar: (options: Parameters<typeof real.createViewerToolbar>[0]) => {
      const toolbar = real.createViewerToolbar(options);
      for (const name of ['previewBtn', 'wrapBtn', 'findBtn', 'gotoLineBtn', 'openExternalBtn', 'shareBtn', 'revealBtn', 'fontSmallerBtn', 'fontLargerBtn', 'copyPathBtn', 'copyContentBtn'] as const) {
        toolbar[name] = null;
      }
      // A host's toolbar may not show the dot of unsaved changes either.
      if (hosts.withoutDirtyDot) Reflect.deleteProperty(toolbar, 'setDirty');
      return toolbar;
    },
  };
});

import { editorOf, installPanelWorld, makePanel, removePanelWorld } from './viewer-panel.scenarios';
import type { PanelWorld } from './viewer-panel.scenarios';

let world: PanelWorld;

beforeEach(() => {
  hosts.withoutDirtyDot = false;
  localStorage.clear();
  world = installPanelWorld();
});

afterEach(() => {
  removePanelWorld();
  document.body.replaceChildren();
});

describe('a panel whose toolbar has only the buttons of a host', () => {
  test('opens, shows a file of every kind and takes the text size without them', () => {
    world.api.platform = 'darwin';
    const panel = makePanel({ storageKey: 'md', previewByDefault: true });
    panel.open('a.md', '/a.md', '# a');
    panel.open('Image', '/pic.png', undefined, { previewType: 'image', mimeType: 'image/png', base64: 'AAEC' });
    panel.open('a.json', '/a.json', '{}');
    panel.open('Nothing', '', '');
    panel._applyFontStep(3);
    expect(panel.container.style.getPropertyValue('--viewer-font-step')).toBe('3');
    expect(panel.toolbar.previewBtn).toBeNull();
  });

  test('toggles the preview and the wrap with no button to say so', () => {
    const panel = makePanel({ storageKey: 'md' });
    panel.open('a.md', '/a.md', '# a');
    panel._togglePreview();
    panel._togglePreview();
    panel._toggleWrap();
    expect(editorOf(panel).wrapExtensions.at(-1)).toEqual([]);
  });
});

describe('a panel whose toolbar does not show unsaved changes', () => {
  test('still tells the host of them', () => {
    hosts.withoutDirtyDot = true;
    const onDirtyChange = vi.fn();
    const panel = makePanel({ onDirtyChange });
    panel.open('a.txt', '/a.txt', 'one');
    editorOf(panel).type('two');
    expect(onDirtyChange).toHaveBeenCalledWith(true);
  });
});
