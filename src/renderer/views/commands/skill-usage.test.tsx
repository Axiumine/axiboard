// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The use of the user's own skills in the Commands palette (skill-usage.tsx):
// the line of each, "Not used", "Open file", and nothing of it when the
// computer sends nothing.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { CommandCatalog, CommandDoc } from '../../../../shared/src/command-catalog-model';
import type { SkillUsageMap } from '../../../common/ipc/commands-api';
import { CommandPaletteView } from './CommandPalette';
import { CommandPaletteController } from './controller';
import { must } from '../../../../testing/must';
import { readSkillUsage, timeAgo, toggleUnused, usageText } from './skill-usage';

const skill = (name: string): CommandDoc => ({ id: `claude:skill:${name}`, cli: 'claude', kind: 'skill', command: `/${name}`, name, description: name, source: 'user' });
const CATALOG: CommandCatalog = { cli: 'claude', target: 'agent', version: {}, docs: { origin: 'bundled' }, entries: [skill('deploy'), skill('lint'), skill('old')] };
const DAY = 86_400_000;
const USAGE: SkillUsageMap = {
  'claude:skill:deploy': { file: '/x/deploy/SKILL.md', used: { count: 12, lastUsedAt: Date.now() - 3 * DAY } },
  'claude:skill:lint': { used: { count: 0 } },
  'claude:skill:old': {},
};

const mocks = () => ({
  getCommandCatalogClis: vi.fn().mockResolvedValue(['claude']),
  getCommandCatalog: vi.fn().mockResolvedValue(CATALOG),
  getSkillUsage: vi.fn().mockResolvedValue(USAGE),
  openFileWindow: vi.fn().mockResolvedValue(true),
});
let api: ReturnType<typeof mocks>;
beforeEach(() => {
  api = mocks();
  Object.assign(window, { api });
});
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  Reflect.deleteProperty(window, 'api');
});

function paletteFor(type?: string) {
  return new CommandPaletteController({
    inWindow: false,
    isMac: () => false,
    activeSessionId: () => 's1',
    openSessions: () => new Map(),
    sessionMap: () => new Map([['s1', { sessionId: 's1', runtime: 'claude', ...(type && { type }) }]]),
    attention: () => new Set(),
    busy: () => new Map(),
  });
}
async function opened(type?: string) {
  const controller = paletteFor(type);
  render(<CommandPaletteView controller={controller} />);
  await act(async () => {
    await controller.loadClis();
    await controller.open();
  });
  return controller;
}
const rows = () => screen.queryAllByRole('option').map((row) => row.textContent);
const press = (element: Element) =>
  act(async () => {
    fireEvent.click(element);
    await Promise.resolve();
  });
const click = (name: string) => press(screen.getByRole('button', { name }));

describe('the palette', () => {
  test('each skill says its use, and Open file opens the one that has a file', async () => {
    await opened();
    expect(api.getSkillUsage).toHaveBeenCalledWith('s1', 'claude');
    expect(rows()).toEqual(['/deployUserdeployUsed 12 times · last 3 days ago', '/lintUserlintNot used', '/oldUseroldNot tracked']);
    await click('Open file');
    expect(api.openFileWindow).toHaveBeenCalledWith('/x/deploy/SKILL.md');
    await press(must(screen.getAllByRole('option')[1]));
    expect(screen.queryByRole('button', { name: 'Open file' })).toBeNull();
  });

  test('a file that does not open is said', async () => {
    api.openFileWindow.mockResolvedValue(false);
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    await opened();
    await click('Open file');
    expect(alert).toHaveBeenCalledWith('Could not open the file.');
  });

  test('Not used lists only those never used, and a search looks everywhere', async () => {
    const controller = await opened();
    await click('Not used');
    expect(rows()).toEqual(['/lintUserlintNot used']);
    expect(screen.getByRole('button', { name: 'Not used' })).toHaveAttribute('aria-pressed', 'true');
    act(() => controller.setQuery('deploy'));
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain('/deploy');
    act(() => controller.setQuery(''));
    await click('Not used');
    expect(rows()).toHaveLength(3);
  });

  test('with no count at all there is no filter', async () => {
    api.getSkillUsage.mockResolvedValue({ 'claude:skill:deploy': {} });
    await opened();
    expect(screen.queryByRole('button', { name: 'Not used' })).toBeNull();
    expect(rows()[0]).toContain('Not tracked');
  });

  test.each([
    ['turned off', () => Promise.resolve(null)],
    ['a read that fails', () => Promise.reject(new Error('down'))],
  ])('%s: the palette as without it', async (_name, answer) => {
    api.getSkillUsage.mockImplementation(answer);
    await opened();
    expect(rows()).toEqual(['/deployUserdeploy', '/lintUserlint', '/oldUserold']);
    expect(screen.queryByRole('button', { name: 'Not used' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open file' })).toBeNull();
  });

  test('a shell reads nothing', async () => {
    await opened('terminal');
    expect(api.getSkillUsage).not.toHaveBeenCalled();
  });

  test('a palette closed while it reads stays closed, and the filter with no palette does nothing', async () => {
    let answer: (usage: SkillUsageMap) => void = () => {};
    api.getSkillUsage.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const controller = paletteFor();
    await controller.loadClis();
    const opening = controller.open();
    await Promise.resolve();
    controller.close();
    answer(USAGE);
    await opening;
    toggleUnused(controller);
    expect(controller.palette).toBeNull();
  });
});

test('the words of a use', async () => {
  const now = 100 * DAY;
  expect([timeAgo(now - 20_000, now), timeAgo(now - 60_000, now), timeAgo(now - 7_200_000, now), timeAgo(now - 40 * DAY, now)]).toEqual(['just now', '1 minute ago', '2 hours ago', '40 days ago']);
  expect(usageText({ count: 1 }, now)).toBe('Used 1 time');
  expect(await readSkillUsage('s1', 'terminal')).toBeNull();
});
