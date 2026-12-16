// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's note (note-panel.tsx) on a page whose islands do not render: the panel and the note window say so
// instead of going on without a body.
// Run: npx vitest run src/renderer/views/files/note-panel-mount.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('../../app/mount', async (original) => ({ ...(await original<object>()), mountIsland: vi.fn() }));

// The first load of the page's modules is slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  Object.assign(window, { api: { focusProjectWindow: () => Promise.resolve(false) } });
});
afterEach(() => {
  document.body.replaceChildren();
});

test('the floating panel throws when its body did not render', async () => {
  const { openProjectNote } = await import('./note-panel');
  await expect(openProjectNote({ id: 'p', name: 'Shop' })).rejects.toThrow('note panel: its body did not render');
});

test('the note window throws when its body did not render', async () => {
  const { renderNoteWindow } = await import('./note-panel');
  expect(() => renderNoteWindow({ id: 'p', name: 'Shop' }, document.createElement('div'))).toThrow('note window: its body did not render');
});
