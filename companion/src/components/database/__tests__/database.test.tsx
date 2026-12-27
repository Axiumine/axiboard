// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { project } from '@/activity/testing/fixtures';
import { pressText, textsOf as texts } from '@/activity/testing/press';
import type { CompactResult, OldData, OldDataDeleted } from '@axiboard/shared/maintenance-types';
import { dayMonthsAgo } from '@axiboard/shared/old-data';
import { DatabaseSection } from '../DatabaseSection';
import { ProjectData } from '../ProjectData';

const MB = 1024 * 1024;
const OLD: OldData = { actions: 1200, sessions: 8, reviews: 0, jobs: 0, phases: 2, todos: 1 };
const DAY = dayMonthsAgo(3, new Date());

const mockCompact = jest.fn<() => Promise<CompactResult>>();
const mockDelete = jest.fn<(projectId: string, day: string, parts: string[]) => Promise<OldDataDeleted>>();
let mockSupported = true;
let mockSpace: { data?: unknown; error: Error | null } = { error: null };
let mockOld: { data?: unknown; error: Error | null } = { error: null };
const mockDays: (string | null)[] = [];

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/database/queries', () => ({
  useDatabaseSupported: () => mockSupported,
  useDatabaseSpace: () => mockSpace,
  useProjectData: (_projectId: string, day: string | null) => {
    mockDays.push(day);
    return day === null ? { data: { bytes: 34 * 1024 * 1024, old: null }, error: null } : mockOld;
  },
  compactDatabase: () => mockCompact(),
  deleteOldData: (projectId: string, day: string, parts: string[]) => mockDelete(projectId, day, parts),
}));

const mounted: ReturnType<typeof createRoot>[] = [];
async function show(element: React.ReactElement) {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(element);
  });
  return renderer;
}

let alert: jest.SpiedFunction<typeof Alert.alert>;
const answerAlert = (label: string) =>
  act(async () => {
    alert.mock.lastCall?.[2]?.find(({ text }) => text === label)?.onPress?.();
  });

beforeEach(() => {
  jest.clearAllMocks();
  mockDays.length = 0;
  mockSupported = true;
  mockSpace = { data: { bytes: 186 * MB, freeBytes: 13 * MB, compacting: false, parts: [{ part: 'search', bytes: 131 * MB }] }, error: null };
  mockOld = { data: { bytes: 34 * MB, old: OLD }, error: null };
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(async () => {
  for (const renderer of mounted.splice(0))
    await act(async () => {
      renderer.unmount();
    });
  alert.mockRestore();
});

describe("the computer's database", () => {
  it('says nothing on a computer that cannot say it', async () => {
    mockSupported = false;
    expect(texts(await show(<DatabaseSection />))).toEqual([]);
    expect(texts(await show(<ProjectData project={project()} />))).toEqual([]);
  });

  it('says how large it is, and compacts it', async () => {
    const renderer = await show(<DatabaseSection />);
    expect(texts(renderer)).toEqual(expect.arrayContaining(['Database', '186 MB, at least 13 MB of it empty: search index 131 MB.']));
    mockCompact.mockResolvedValue({ before: 186 * MB, after: 141 * MB });
    await pressText(renderer, 'Compact now');
    expect(texts(renderer)).toContain('It took 186 MB, now 141 MB.');
    mockCompact.mockRejectedValue(new Error('The disk is full.'));
    await pressText(renderer, 'Compact now');
    expect(texts(renderer)).toContain('It was not compacted. The disk is full.');
    expect(texts(renderer)).not.toContain('It took 186 MB, now 141 MB.');
  });

  it('cannot be asked again while the computer compacts it, and says what went wrong', async () => {
    mockSpace = { data: { bytes: MB, freeBytes: 0, compacting: true, parts: [] }, error: null };
    expect(texts(await show(<DatabaseSection />))).toContain('Compacting…');
    mockSpace = { error: new Error('Not connected') };
    const failed = texts(await show(<DatabaseSection />));
    expect(failed).toContain('Not connected');
    expect(failed).not.toContain('Compact now');
  });
});

describe('the data of a project', () => {
  it('is counted only when it is to be deleted, and deleted after asking', async () => {
    const renderer = await show(<ProjectData project={project()} />);
    expect(texts(renderer).some((text) => text.startsWith('About 34 MB of the database'))).toBe(true);
    expect(mockDays.every((day) => day === null)).toBe(true);
    await pressText(renderer, 'Delete old data…');
    expect(mockDays).toContain(DAY);
    expect(texts(renderer)).toEqual(expect.arrayContaining([`Before ${DAY}`, 'Activity: 1,200 actions in 8 sessions', 'Software factory: nothing that old', 'Plan archive: 2 phases, 1 todo']));
    await pressText(renderer, 'Plan archive: 2 phases, 1 todo');
    await pressText(renderer, 'Delete…');
    expect(alert).toHaveBeenCalledWith(`Delete what is from before ${DAY}?`, expect.stringMatching(/^1,200 actions in 8 sessions\.\n\nThis cannot be undone/), expect.any(Array));
    expect(mockDelete).not.toHaveBeenCalled();
    mockDelete.mockResolvedValue({ deleted: { ...OLD, phases: 0, todos: 0 }, canCompact: true });
    await answerAlert('Delete');
    expect(mockDelete).toHaveBeenCalledWith('p1', DAY, ['activity']);
    expect(texts(renderer)).toEqual(expect.arrayContaining(['Deleted 1,200 actions in 8 sessions.', 'Compact now', 'Delete old data…']));
    await pressText(renderer, 'Delete old data…');
    expect(texts(renderer)).not.toContain('Deleted 1,200 actions in 8 sessions.');
  });

  it('gives a part back when it is ticked again', async () => {
    const renderer = await show(<ProjectData project={project()} />);
    await pressText(renderer, 'Delete old data…');
    await pressText(renderer, 'Activity: 1,200 actions in 8 sessions');
    await pressText(renderer, 'Activity: 1,200 actions in 8 sessions');
    await pressText(renderer, 'Delete…');
    mockDelete.mockRejectedValue(new Error('database is locked'));
    await answerAlert('Delete');
    expect(mockDelete).toHaveBeenCalledWith('p1', DAY, ['activity', 'plan']);
    expect(texts(renderer)).toEqual(expect.arrayContaining(['database is locked', 'Delete…']));
  });

  it('has nothing to delete while it is counted, or when the computer refuses the day', async () => {
    mockOld = { error: null };
    const renderer = await show(<ProjectData project={project()} />);
    await pressText(renderer, 'Delete old data…');
    expect(texts(renderer)).toContain('Activity: counting…');
    expect(await pressText(renderer, 'Delete…')).toBe(false);
    mockOld = { error: new Error('Choose a day, such as 2026-01-31.') };
    const refused = await show(<ProjectData project={project()} />);
    await pressText(refused, 'Delete old data…');
    expect(texts(refused)).toContain('Choose a day, such as 2026-01-31.');
    await pressText(refused, 'Cancel');
    expect(texts(refused)).toContain('Delete old data…');
    expect(mockDelete).not.toHaveBeenCalled();
  });
});
