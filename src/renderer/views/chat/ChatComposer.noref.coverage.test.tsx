// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The composer's height effect when its field is not there to measure: it leaves everything as it is. React always
// attaches the field first, so the test holds the ref back to reach the guard.
// Run: npx vitest run src/renderer/views/chat/ChatComposer.noref.coverage.test.tsx
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    // A ref whose `current` ignores what React assigns: the field is never found.
    useRef: (initial: unknown) => {
      const held = { current: initial };
      Object.defineProperty(held, 'current', { get: () => initial, set: () => {} });
      return held;
    },
  };
});

import { ChatComposer } from './ChatComposer';

afterEach(cleanup);

// The composer reads the Attachments switch.
Object.assign(window, { api: { getSetting: () => Promise.resolve(null), onGlobalSettingsChanged: () => {} } });

test('with no field to measure the height is left alone', () => {
  render(<ChatComposer sessionId="s1" cli="Claude" running activity="idle" onOpenTerminal={() => {}} />);
  const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message Claude' });
  expect(field.style.height).toBe('');
  expect(field.style.overflowY).toBe('');
});
