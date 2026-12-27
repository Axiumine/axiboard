// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opening an archived session: the user is asked first, and main takes it out of the archive. Its collaborators are doubles.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropApi, setApi } from '../../../../testing/apptest-window';

const doubles = vi.hoisted(() => ({
  loadProjects: vi.fn(),
  alertOnTarget: vi.fn(),
  confirmOnTarget: vi.fn(),
}));

vi.mock('../../terminal/terminal-manager', () => ({ createTerminalEntry: vi.fn(), destroySession: vi.fn(), fitAndScroll: vi.fn(), safeFit: vi.fn(), showSession: vi.fn() }));
vi.mock('../../views/files/file-panel', () => ({ setSessionMcpActive: vi.fn() }));
vi.mock('../../views/dialogs/session-launch', () => ({ openRawTerminalSession: vi.fn(), resolveDefaultSessionOptions: vi.fn() }));
vi.mock('../../views/projects/helpers-island', () => ({ projectHelpers: () => ({ injectPendingIntoTree: vi.fn() }) }));
vi.mock('../../views/session-window/session-window', () => ({ endTerminalReplay: vi.fn() }));
vi.mock('./sidebar-controls', () => ({ refreshSidebar: vi.fn() }));
vi.mock('./running', () => ({ pollActiveSessions: vi.fn(), updateTerminalHeader: vi.fn() }));
vi.mock('./projects', () => ({ loadProjects: doubles.loadProjects }));
vi.mock('../../views/split/session-split', () => ({ rememberLaunchSpec: vi.fn(), readLaunchSpecs: vi.fn() }));
vi.mock('../../views/sidebar/reveal', () => ({ withReveal: (_name: string, fn: unknown) => fn }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: doubles.alertOnTarget, confirmOnTarget: doubles.confirmOnTarget }));

import * as open from './open-session';
import type { AppSession } from './state';

const api = { archiveSession: vi.fn() };

beforeEach(() => {
  for (const fn of Object.values(doubles)) fn.mockReset();
  api.archiveSession.mockReset();
  doubles.loadProjects.mockResolvedValue(undefined);
  setApi(api);
});

afterEach(() => {
  dropApi();
});

describe('the archive', () => {
  it('lets a session that is not archived through', async () => {
    expect(await open.unarchiveSessionBeforeOpen({ sessionId: 'a' })).toBe(true);
    expect(doubles.confirmOnTarget).not.toHaveBeenCalled();
  });

  it('asks before it takes an archived session out, and stops on a no', async () => {
    doubles.confirmOnTarget.mockReturnValue(false);
    expect(await open.unarchiveSessionBeforeOpen({ sessionId: 'a', archived: 1, name: '' })).toBe(false);
    expect(doubles.confirmOnTarget).toHaveBeenCalledWith('“This session” is archived.\n\nUnarchive it and open it?');
    expect(api.archiveSession).not.toHaveBeenCalled();
  });

  it('unarchives on a yes, and loads the projects again', async () => {
    doubles.confirmOnTarget.mockReturnValue(true);
    api.archiveSession.mockResolvedValue(null);
    const session = { sessionId: 'a', archived: 1, summary: 'Old one' } as AppSession;
    expect(await open.unarchiveSessionBeforeOpen(session)).toBe(true);
    expect(doubles.confirmOnTarget).toHaveBeenCalledWith('“Old one” is archived.\n\nUnarchive it and open it?');
    expect(api.archiveSession).toHaveBeenCalledWith('a', 0);
    expect(session.archived).toBe(0);
    expect(doubles.loadProjects).toHaveBeenCalled();
  });

  it('says why when main cannot unarchive', async () => {
    api.archiveSession.mockResolvedValue({ error: 'locked' });
    const session = { sessionId: 'a', archived: 1 } as AppSession;
    expect(await open.unarchiveSession(session)).toBe(false);
    expect(doubles.alertOnTarget).toHaveBeenCalledWith('locked');
    expect(session.archived).toBe(1);
    expect(doubles.loadProjects).not.toHaveBeenCalled();
  });
});
