// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialog of a project's agent setup opened from a widget (open-changes.tsx), in the window the user is in.
// Run: npx vitest run src/renderer/views/agent-setup/open-changes.test.tsx
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';

vi.mock('./ChangesDialog', () => ({
  ChangesDialog: ({ projectId, onClose }: { projectId: string; onClose: () => void }) => (
    <button type="button" id="dialog" onClick={onClose}>
      {projectId}
    </button>
  ),
}));

import { openAgentSetup } from './open-changes';

beforeEach(() => {
  document.body.replaceChildren();
});
afterEach(() => {
  document.body.replaceChildren();
});

test('it is drawn for the project, and leaves nothing on the page when it is closed; two can follow each other', async () => {
  for (const projectId of ['p1', 'p2']) {
    await act(async () => {
      openAgentSetup(projectId);
      await Promise.resolve();
    });
    const dialog = must(document.getElementById('dialog'));
    expect(dialog.textContent).toBe(projectId);
    await act(async () => {
      dialog.click();
      await Promise.resolve();
    });
    expect(document.body.childElementCount).toBe(0);
  }
});
