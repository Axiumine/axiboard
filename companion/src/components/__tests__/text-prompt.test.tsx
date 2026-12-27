// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { TextPrompt } from '../TextPrompt';

let mockRoom = { keyboard: 0, room: 600, tight: false };
jest.mock('@/layout/useModalKeyboard', () => ({
  useDialogRoom: () => mockRoom,
  useModalKeyboard: () => mockRoom.keyboard,
}));

// The host view of the field: the same object for as long as React keeps the field mounted, a new one when it mounts it again.
const field = (renderer: ReturnType<typeof createRoot>) => renderer.container.queryAll((node) => node.type === 'TextInput')[0]?.unstable_fiber?.stateNode;

describe('TextPrompt', () => {
  it('keeps its text field when the dialog packs itself for the keyboard, so the field keeps its focus and the keyboard stays where the user put it', async () => {
    const renderer = createRoot();
    await act(async () => {
      renderer.render(<TextPrompt visible title="Add" onSubmit={() => {}} onClose={() => {}} />);
    });
    const before = field(renderer);
    expect(before).toBeDefined();
    mockRoom = { keyboard: 300, room: 100, tight: true };
    await act(async () => {
      renderer.render(<TextPrompt visible title="Add" onSubmit={() => {}} onClose={() => {}} />);
    });
    expect(field(renderer) === before).toBe(true);
    mockRoom = { keyboard: 0, room: 600, tight: false };
    await act(async () => {
      renderer.render(<TextPrompt visible title="Add" onSubmit={() => {}} onClose={() => {}} />);
    });
    expect(field(renderer) === before).toBe(true);
  });
});
