// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session's row of the Sessions tab: what it draws from its data, and what its buttons do.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { SidebarSession } from '../types';
import { fakeEnv, rowData, sessionData } from './sessions-fixtures.scenarios';
import type { SessionRowData } from './model';

vi.mock('./env', async () => ({ env: (await import('./sessions-fixtures.scenarios')).fakeEnv }));
const actions = vi.hoisted(() => ({
  folderOfSession: vi.fn(),
  stopOrDismiss: vi.fn(),
  toggleArchive: vi.fn(async () => {}),
  toggleSessionStar: vi.fn(async () => {}),
}));
vi.mock('./actions', () => actions);
const menu = vi.hoisted(() => ({ sessionMoreMenuItems: vi.fn() }));
vi.mock('./menu', () => menu);

import { SessionRow } from './SessionRow';
import { SidebarUi } from './ui-state';
import { setSessionContext } from '../../../state/session-context';
import { callsOf } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

/** The row as the tree draws it: again when the state of the list changes. */
function Harness({ row, bound, ui, generation = 1 }: Readonly<{ row: SessionRowData; bound: SidebarSession | undefined; ui: SidebarUi; generation?: number }>) {
  useSyncExternalStore(ui.subscribe, ui.getVersion);
  return <SessionRow row={row} bound={bound} ui={ui} generation={generation} />;
}

function root(container: HTMLElement): HTMLElement {
  const found = container.querySelector<HTMLElement>('[data-session-id]');
  if (!found) throw new Error('no row drawn');
  return found;
}

const api = {
  renameSession: vi.fn(async () => {}),
  // What the warning about a file two sessions changed listens to and reads (views/checks).
  getFileConflicts: () => Promise.resolve({}),
  onActivityChanged: () => () => {},
  onProcessExited: () => () => {},
  onCliBusyState: () => () => {},
};
let ui: SidebarUi;
let session: SidebarSession;

function draw(row: SessionRowData = rowData('a'), bound: SidebarSession | undefined = session) {
  return render(<Harness row={row} bound={bound} ui={ui} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  fakeEnv.reset();
  actions.folderOfSession.mockReset();
  menu.sessionMoreMenuItems.mockReset();
  window.api = unchecked<typeof window.api>(api);
  ui = new SidebarUi();
  session = sessionData('a', { summary: 'Original summary', aiTitle: 'AI title' });
});

describe('what a row shows', () => {
  test('the context of its session, beside the time, and nothing while it is not known', () => {
    const { container } = draw();
    expect(container.querySelector('.context-meter')).toBeNull();
    act(() => setSessionContext('a', { tokens: 142_000, window: null }));
    expect(screen.getByRole('img', { name: 'Context: 142k tokens' }).parentElement?.className).toBe('session-meta');
    act(() => setSessionContext('a', null));
    expect(container.querySelector('.context-meter')).toBeNull();
  });

  test('a plain row has its classes, ids, summary, time and the usual buttons', () => {
    const { container } = draw(rowData('a', { className: 'session-item has-running-pty', active: true, timeText: '3h ago · 4 msgs' }));
    const row = root(container);
    expect(row.className).toBe('session-item has-running-pty active');
    expect(row.id).toBe('si-a');
    expect(row.dataset.sessionId).toBe('a');
    expect(container.querySelector('.session-summary')?.textContent).toBe('Summary of a');
    expect(container.querySelector('.session-time')?.textContent).toBe('3h ago · 4 msgs');
    expect(container.querySelector('.session-time')?.getAttribute('title')).toBe('a');
    expect(container.querySelector('.session-mark')?.getAttribute('title')).toBe('Claude session');
    expect(container.querySelector('.session-middle')?.firstElementChild?.className).toBe('row-state is-stopped');
    expect(container.querySelector('.row-state')?.textContent).toBe('Closed');
    expect(container.querySelector('.session-archive-btn')?.getAttribute('title')).toBe('Archive');
    expect(container.querySelector('.session-fork-btn')?.getAttribute('title')).toBe('Fork session');
    expect(container.querySelector('.session-unread-btn')?.getAttribute('title')).toBe('Mark as unread');
    expect(container.querySelector('.session-stop-btn')?.getAttribute('title')).toBe('Stop session');
    expect(container.querySelector('.session-more-btn')?.getAttribute('aria-haspopup')).toBe('menu');
    expect(container.querySelector('.session-exclude-btn')).toBeNull();
    expect(container.querySelector('.session-project')).toBeNull();
    expect(container.querySelector('.session-folder')).toBeNull();
    expect(container.querySelector('.session-schedule-chip')).toBeNull();
    expect(container.querySelector('.session-launch-chip')).toBeNull();
  });

  test('a pinned, running session with its owner, folder, track, memory and chips', () => {
    fakeEnv.sessionActivity.mockReturnValue('idle');
    const { container } = draw(
      rowData('a', {
        starred: true,
        pinTitle: 'Unpin session',
        pinColor: '#f5be3c',
        leaveOut: true,
        dismissible: true,
        stopTitle: 'Dismiss session',
        owner: { name: 'Demo' },
        folder: { text: 'work/demo', title: '/work/demo' },
        trackHtml: '<i class="track">T</i>',
        ram: { props: { className: 'session-ram has-ram' }, text: '1.2 GB' },
        scheduleChipHtml: '<i class="sched">S</i>',
        launchChipHtml: '<i class="launch">L</i>',
      }),
    );
    const pin = container.querySelector<HTMLElement>('.session-pin');
    expect(pin?.className).toBe('session-pin pinned');
    expect(pin?.getAttribute('aria-pressed')).toBe('true');
    expect(pin?.style.color).not.toBe('');
    expect(container.querySelector('.row-state')?.className).toBe('row-state is-idle');
    expect(container.querySelector('.session-exclude-btn')?.getAttribute('title')).toBe('Leave out of this search');
    expect(container.querySelector('.session-project')?.textContent).toBe('Demo');
    expect(container.querySelector('.session-project')?.getAttribute('title')).toBe('Project: Demo');
    // Its project says where it is: the folder goes to the third line.
    expect(container.querySelector('.session-middle .session-folder')).toBeNull();
    expect(container.querySelector('.session-meta .session-folder')?.textContent).toBe('work/demo');
    expect(container.querySelector('.session-track .track')?.textContent).toBe('T');
    expect(container.querySelector('.session-ram')?.textContent).toBe('1.2 GB');
    expect(container.querySelector('.session-schedule-chip .sched')?.textContent).toBe('S');
    expect(container.querySelector('.session-launch-chip .launch')?.textContent).toBe('L');
    expect(container.querySelector('.session-stop-btn')?.className).toBe('session-stop-btn session-dismiss-btn');
    expect(container.querySelector('.session-stop-btn')?.getAttribute('aria-label')).toBe('Dismiss session');
  });

  test('a session of no project names its folder on the second line', () => {
    const { container } = draw(rowData('a', { folder: { text: 'work/demo', title: '/work/demo' } }));
    expect(container.querySelector('.session-middle .session-folder')?.getAttribute('title')).toBe('/work/demo');
    expect(container.querySelector('.session-meta .session-folder')).toBeNull();
  });

  test('a pin with no color and no star has no inline color and is not pressed', () => {
    const { container } = draw();
    const pin = container.querySelector<HTMLElement>('.session-pin');
    expect(pin?.getAttribute('aria-pressed')).toBe('false');
    expect(pin?.getAttribute('style')).toBeNull();
  });

  test('a terminal row has no archive and no fork button', () => {
    const { container } = draw(rowData('a', { archiveButton: false, forkButton: false }));
    expect(container.querySelector('.session-archive-btn')).toBeNull();
    expect(container.querySelector('.session-fork-btn')).toBeNull();
  });

  test('a row with no record of its session has no handlers', () => {
    const { container } = render(<Harness row={rowData('a', { leaveOut: true })} bound={undefined} ui={ui} />);
    for (const selector of ['[data-session-id]', '.session-summary', '.session-exclude-btn', '.session-pin', '.session-archive-btn', '.session-fork-btn', '.session-unread-btn', '.session-stop-btn', '.session-more-btn']) {
      const target = container.querySelector(selector);
      if (!target) throw new Error('missing ' + selector);
      fireEvent.click(target);
      fireEvent.doubleClick(target);
    }
    expect(fakeEnv.selectSession).not.toHaveBeenCalled();
    expect(actions.toggleSessionStar).not.toHaveBeenCalled();
    expect(actions.stopOrDismiss).not.toHaveBeenCalled();
    expect(actions.toggleArchive).not.toHaveBeenCalled();
    expect(fakeEnv.showContextMenu).not.toHaveBeenCalled();
    expect(ui.renaming.size).toBe(0);
  });
});

describe('the buttons', () => {
  test('a click on the row opens the session', () => {
    const { container } = draw();
    fireEvent.click(root(container));
    expect(fakeEnv.selectSession).toHaveBeenCalledWith(session);
  });

  test('pin, archive, stop and leave out act on the session, and do not open it', () => {
    const { container } = draw(rowData('a', { leaveOut: true }));
    fireEvent.click(unchecked<Element>(container.querySelector('.session-pin')));
    expect(actions.toggleSessionStar).toHaveBeenCalledWith(session);
    fireEvent.click(unchecked<Element>(container.querySelector('.session-archive-btn')));
    expect(actions.toggleArchive).toHaveBeenCalledWith(session);
    fireEvent.click(unchecked<Element>(container.querySelector('.session-stop-btn')));
    expect(actions.stopOrDismiss).toHaveBeenCalledWith('a');
    fireEvent.click(unchecked<Element>(container.querySelector('.session-exclude-btn')));
    expect(fakeEnv.leaveOutOfSearch).toHaveBeenCalledWith({ sessionId: 'a' });
    expect(fakeEnv.selectSession).not.toHaveBeenCalled();
  });

  test('the unread button marks a read session as unread, and a session with a reply as read', () => {
    const { container } = draw();
    fireEvent.click(unchecked<Element>(container.querySelector('.session-unread-btn')));
    expect(fakeEnv.markUnread).toHaveBeenCalledWith('a');
    expect(fakeEnv.clearUnread).not.toHaveBeenCalled();
    fakeEnv.responseReadySessions.add('a');
    fireEvent.click(unchecked<Element>(container.querySelector('.session-unread-btn')));
    expect(fakeEnv.clearUnread).toHaveBeenCalledWith('a');
    expect(fakeEnv.refreshSidebar).toHaveBeenCalledTimes(2);
    expect(fakeEnv.selectSession).not.toHaveBeenCalled();
  });

  test('fork starts from the folder that holds the session, and does nothing without one', () => {
    const { container } = draw();
    fireEvent.click(unchecked<Element>(container.querySelector('.session-fork-btn')));
    expect(fakeEnv.forkSession).not.toHaveBeenCalled();
    const folder = { projectPath: '/work/demo', sessions: [session] };
    actions.folderOfSession.mockReturnValue(folder);
    fireEvent.click(unchecked<Element>(container.querySelector('.session-fork-btn')));
    expect(actions.folderOfSession).toHaveBeenCalledWith('a');
    expect(fakeEnv.forkSession).toHaveBeenCalledWith(session, folder);
  });

  test('the more button opens the menu of the session beside it, and its rename starts a rename', () => {
    const items = [{ label: 'Rename session' }];
    menu.sessionMoreMenuItems.mockReturnValue(items);
    const { container } = draw();
    const more = container.querySelector('.session-more-btn');
    fireEvent.click(unchecked<Element>(more));
    expect(menu.sessionMoreMenuItems).toHaveBeenCalledTimes(1);
    const [forSession, target] = unchecked<[SidebarSession, { anchor: Element; rename(): void }]>(callsOf(menu.sessionMoreMenuItems).at(0));
    expect(forSession).toBe(session);
    expect(target.anchor).toBe(more);
    expect(fakeEnv.showContextMenu).toHaveBeenCalledWith(items, { anchor: more });
    act(() => {
      target.rename();
    });
    expect(container.querySelector('input.session-rename-input')).not.toBeNull();
  });
});

describe('a rename', () => {
  function startRename(row = rowData('a')) {
    const view = draw(row);
    fireEvent.doubleClick(unchecked<Element>(view.container.querySelector('.session-summary')));
    const input = view.container.querySelector<HTMLInputElement>('input.session-rename-input');
    if (!input) throw new Error('no rename input');
    return { ...view, input };
  }

  test('a double click on the summary opens an input with the name, selected, in focus', () => {
    session.name = 'My name';
    const { container, input } = startRename();
    expect(input.value).toBe('My name');
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe('My name'.length);
    expect(container.querySelector('.session-summary')).toBeNull();
  });

  test('the row stays as it was, drawn from the row the rename began on', () => {
    const { container } = startRename(rowData('a', { className: 'session-item first' }));
    expect(root(container).className).toBe('session-item first');
    root(container).className = 'changed by hand';
    expect(root(container).className).toBe('changed by hand');
  });

  test('Enter saves the new name and shows it as typed', async () => {
    const { container, input } = startRename();
    fireEvent.change(input, { target: { value: '  New name  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await vi.waitFor(() => {
      expect(container.querySelector('.session-summary')?.textContent).toBe('New name');
    });
    expect(api.renameSession).toHaveBeenCalledWith('a', 'New name');
    expect(session.name).toBe('New name');
  });

  test('a name equal to the title, or empty, takes the name off, and the title shows', async () => {
    for (const typed of ['AI title', '   ']) {
      ui = new SidebarUi();
      session.name = 'Old';
      api.renameSession.mockClear();
      const { container, input, unmount } = startRename();
      fireEvent.change(input, { target: { value: typed } });
      fireEvent.blur(input);
      await vi.waitFor(() => {
        expect(container.querySelector('.session-summary')?.textContent).toBe('AI title');
      });
      expect(api.renameSession).toHaveBeenCalledWith('a', null);
      expect(session.name).toBeNull();
      unmount();
    }
  });

  test('with no title the summary is the fallback', async () => {
    session = sessionData('a', { summary: 'Only summary' });
    const { container, input } = startRename();
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    await vi.waitFor(() => {
      expect(container.querySelector('.session-summary')?.textContent).toBe('Only summary');
    });
    expect(api.renameSession).toHaveBeenCalledWith('a', null);
  });

  test('Escape gives the rename up: the input goes and nothing is saved, even when the focus is lost', () => {
    session.name = 'Kept';
    const { container, input } = startRename();
    fireEvent.change(input, { target: { value: 'Typed' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(container.querySelector('input.session-rename-input')).toBeNull();
    expect(container.querySelector('.session-summary')?.textContent).toBe('Kept');
    fireEvent.blur(input);
    expect(api.renameSession).not.toHaveBeenCalled();
  });

  test('Escape shows the name, else the title, else the summary', () => {
    for (const [fields, shown] of [
      [{ name: 'Name' }, 'Name'],
      [{ name: null }, 'AI title'],
      [{ name: null, aiTitle: null }, 'Original summary'],
    ] as const) {
      ui = new SidebarUi();
      Object.assign(session, { name: null, aiTitle: 'AI title' }, fields);
      const { container, input, unmount } = startRename();
      fireEvent.keyDown(input, { key: 'Escape' });
      expect(container.querySelector('.session-summary')?.textContent).toBe(shown);
      unmount();
    }
  });

  test('another key changes nothing', () => {
    const { input } = startRename();
    fireEvent.keyDown(input, { key: 'a' });
    expect(input.isConnected).toBe(true);
    expect(api.renameSession).not.toHaveBeenCalled();
  });

  test('a rename that was cancelled saves nothing when the input loses the focus afterwards', () => {
    const { input } = startRename();
    const entry = ui.renaming.get('a');
    if (!entry) throw new Error('no rename open');
    entry.cancelled = true;
    fireEvent.blur(input);
    expect(api.renameSession).not.toHaveBeenCalled();
  });
});

test('the summary shows what a finished rename left, until the next render', () => {
  ui.overrides.set('a', 'As typed');
  const { container } = draw();
  expect(container.querySelector('.session-summary')?.textContent).toBe('As typed');
  expect(screen.queryByText('Summary of a')).toBeNull();
});

test("a new render of the data puts the class right again, and a draw of the tree's own state does not", () => {
  const { container, rerender } = draw(rowData('a', { className: 'session-item' }));
  root(container).classList.add('needs-attention');
  rerender(<Harness row={rowData('a', { className: 'session-item' })} bound={session} ui={ui} generation={1} />);
  expect(root(container).classList.contains('needs-attention')).toBe(true);
  rerender(<Harness row={rowData('a', { className: 'session-item' })} bound={session} ui={ui} generation={2} />);
  expect(root(container).classList.contains('needs-attention')).toBe(false);
});
