// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import type { Project } from '@/projects/model';
import { conversationOpens } from '../model';

// The rest of the activity rows is shared/src/activity-rows.ts, tested with the desktop's suite.
describe('the conversation of a session', () => {
  it('opens only when the project has the session', () => {
    const project = { sessions: [{ sessionId: 's1' }], tracks: [{ sessions: [{ sessionId: 's2' }] }] } as unknown as Project;
    expect(conversationOpens(project, 's1')).toBe(true);
    expect(conversationOpens(project, 's2')).toBe(true);
    expect(conversationOpens(project, 's3')).toBe(false);
  });
});
