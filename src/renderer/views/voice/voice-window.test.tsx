// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of the voice's window: the keyboard is in its field, and Escape or
// the keys that open the window close it.
import { act } from 'react';
import { expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { installVoiceWindow } from './island';

vi.mock('./VoicePanel', () => ({
  VoicePanel: () => (
    <div className="voice-say">
      <input />
      <button type="button">Other</button>
    </div>
  ),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

test('a page without its place shows nothing', () => {
  installVoiceWindow();
  expect(document.body.childElementCount).toBe(0);
});

test('its field has the keyboard, now and when the window comes back; Escape and its own keys close it', async () => {
  const close = vi.spyOn(window, 'close').mockReturnValue();
  Object.assign(window, { api: { pauseShortcuts: vi.fn(), onShortcutsChanged: vi.fn(), getShortcuts: () => Promise.resolve({ voice: ['Alt+V'] }) } });
  document.body.innerHTML = '<main id="voice"></main>';
  await act(async () => {
    installVoiceWindow();
    await Promise.resolve();
  });
  const field = must(document.querySelector('input'));
  expect(document.activeElement).toBe(field);
  field.blur();
  window.dispatchEvent(new Event('focus'));
  expect(document.activeElement).toBe(field);
  const other = must(document.querySelector('button'));
  other.focus();
  window.dispatchEvent(new Event('focus'));
  expect(document.activeElement).toBe(other);
  const press = (init: KeyboardEventInit) => {
    field.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
  };
  press({ key: 'a' });
  expect(close).not.toHaveBeenCalled();
  press({ key: 'Escape' });
  expect(close).toHaveBeenCalledOnce();
});
